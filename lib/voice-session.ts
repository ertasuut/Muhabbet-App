import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { toMillis } from '@/lib/types'

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
]
const STALE_MS = 90_000
const HEARTBEAT_MS = 25_000
const RETRY_MS = 2_000

export type PeerConnectionState = 'connecting' | 'connected' | 'failed'

export type MediaFlags = { muted: boolean; deafened: boolean; camera: boolean }

export type VoiceDeviceOptions = {
  audioInputId?: string
  videoInputId?: string
  echoCancellation?: boolean
  noiseSuppression?: boolean
  autoGainControl?: boolean
}

export type RemoteParticipant = MediaFlags & {
  uid: string
  stream: MediaStream | null
  connection: PeerConnectionState
}

type Peer = {
  pc: RTCPeerConnection
  remoteSession: string
  stream: MediaStream
  pending: RTCIceCandidateInit[]
  connection: PeerConnectionState
}

type RemoteMeta = MediaFlags & { sessionId: string }

type SignalType = 'offer' | 'answer' | 'candidate'

export class VoiceSession {
  readonly sessionId = crypto.randomUUID()
  cameraStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private peers = new Map<string, Peer>()
  private earlyCandidates = new Map<string, RTCIceCandidateInit[]>()
  private remote = new Map<string, RemoteMeta>()
  private unsubs: Unsubscribe[] = []
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private queue: Promise<void> = Promise.resolve()
  private closed = false
  private flags: MediaFlags = { muted: false, deafened: false, camera: false }
  private readonly base: string

  constructor(
    private readonly db: Firestore,
    private readonly uid: string,
    serverId: string,
    channelId: string,
    private readonly onChange: () => void,
    private readonly deviceOptions: VoiceDeviceOptions = {},
  ) {
    this.base = `servers/${serverId}/channels/${channelId}`
  }

  get localStream() {
    return this.micStream
  }

  private get micTrack() {
    return this.micStream?.getAudioTracks()[0] ?? null
  }

  private get cameraTrack() {
    return this.cameraStream?.getVideoTracks()[0] ?? null
  }

  private get ownDoc() {
    return doc(this.db, `${this.base}/voice/${this.uid}`)
  }

  async start() {
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: this.deviceOptions.echoCancellation ?? true,
      noiseSuppression: this.deviceOptions.noiseSuppression ?? true,
      autoGainControl: this.deviceOptions.autoGainControl ?? true,
      ...(this.deviceOptions.audioInputId && this.deviceOptions.audioInputId !== 'default'
        ? { deviceId: { ideal: this.deviceOptions.audioInputId } }
        : {}),
    }
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      })
    } catch {
      throw new Error('Mikrofona erişilemedi. Tarayıcı izinlerini kontrol et.')
    }
    if (this.closed) {
      this.micStream.getTracks().forEach((t) => t.stop())
      return
    }
    this.applyMicEnabled()

    await setDoc(this.ownDoc, { sessionId: this.sessionId, ...this.flags, lastSeen: serverTimestamp() })
    this.heartbeat = setInterval(() => {
      updateDoc(this.ownDoc, { lastSeen: serverTimestamp() }).catch(() => {})
    }, HEARTBEAT_MS)

    this.unsubs.push(
      onSnapshot(collection(this.db, `${this.base}/voice`), (snap) => this.onVoiceDocs(snap)),
      onSnapshot(query(collection(this.db, `${this.base}/signals`), where('to', '==', this.uid)), (snap) => {
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue
          const data = change.doc.data()
          deleteDoc(change.doc.ref).catch(() => {})
          this.enqueue(() => this.handleSignal(data))
        }
      }),
    )
    this.onChange()
  }

  stop() {
    if (this.closed) return
    this.closed = true
    this.unsubs.forEach((u) => u())
    this.unsubs = []
    if (this.heartbeat) clearInterval(this.heartbeat)
    for (const id of [...this.peers.keys()]) this.closePeer(id)
    this.micStream?.getTracks().forEach((t) => t.stop())
    this.cameraStream?.getTracks().forEach((t) => t.stop())
    this.micStream = null
    this.cameraStream = null
    deleteDoc(this.ownDoc).catch(() => {})
  }

  async update(next: MediaFlags) {
    this.flags = { ...next }
    this.applyMicEnabled()

    if (next.camera && !this.cameraStream) {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 360 },
            frameRate: { ideal: 24 },
            ...(this.deviceOptions.videoInputId && this.deviceOptions.videoInputId !== 'default'
              ? { deviceId: { ideal: this.deviceOptions.videoInputId } }
              : {}),
          },
        })
      } catch {
        this.flags.camera = false
        throw new Error('Kameraya erişilemedi. Tarayıcı izinlerini kontrol et.')
      }
      if (this.closed || !this.flags.camera) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.cameraStream = stream
      await this.replaceVideoTrack(this.cameraTrack)
    } else if (!next.camera && this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop())
      this.cameraStream = null
      await this.replaceVideoTrack(null)
    }

    if (!this.closed && this.micStream) {
      updateDoc(this.ownDoc, { ...this.flags }).catch(() => {})
    }
    this.onChange()
  }

  participants(): RemoteParticipant[] {
    return [...this.remote.entries()].map(([uid, meta]) => {
      const peer = this.peers.get(uid)
      return {
        uid,
        muted: meta.muted,
        deafened: meta.deafened,
        camera: meta.camera,
        stream: peer?.stream ?? null,
        connection: peer?.connection ?? 'connecting',
      }
    })
  }

  private applyMicEnabled() {
    const track = this.micTrack
    if (track) track.enabled = !this.flags.muted && !this.flags.deafened
  }

  private enqueue(task: () => Promise<void>) {
    this.queue = this.queue.then(task).catch((err) => {
      console.error('[voice] signaling error', err)
    })
  }

  private onVoiceDocs(snap: QuerySnapshot<DocumentData>) {
    const now = Date.now()
    const next = new Map<string, RemoteMeta>()
    snap.forEach((d) => {
      if (d.id === this.uid) return
      const data = d.data({ serverTimestamps: 'estimate' })
      if (typeof data.sessionId !== 'string') return
      if (now - toMillis(data.lastSeen) > STALE_MS) return
      next.set(d.id, {
        sessionId: data.sessionId,
        muted: !!data.muted,
        deafened: !!data.deafened,
        camera: !!data.camera,
      })
    })
    this.remote = next
    this.enqueue(() => this.reconcile())
    this.onChange()
  }

  private async reconcile() {
    if (this.closed) return
    for (const [id, peer] of this.peers) {
      const meta = this.remote.get(id)
      if (!meta || meta.sessionId !== peer.remoteSession) this.closePeer(id)
    }
    for (const [id, meta] of this.remote) {
      if (this.peers.has(id) || this.uid > id) continue
      await this.call(id, meta.sessionId)
    }
  }

  private createPeer(id: string, remoteSession: string) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const key = `${id}:${remoteSession}`
    const peer: Peer = {
      pc,
      remoteSession,
      stream: new MediaStream(),
      pending: this.earlyCandidates.get(key) ?? [],
      connection: 'connecting',
    }
    this.earlyCandidates.delete(key)

    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(id, remoteSession, 'candidate', e.candidate.toJSON())
    }
    pc.ontrack = (e) => {
      peer.stream = new MediaStream([...peer.stream.getTracks(), e.track])
      this.onChange()
    }
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return
      const state = pc.connectionState
      if (state === 'connected') {
        peer.connection = 'connected'
      } else if (state === 'failed') {
        peer.connection = 'failed'
        this.closePeer(id)
        if (this.uid < id) setTimeout(() => this.enqueue(() => this.reconcile()), RETRY_MS)
      } else if (state !== 'closed') {
        peer.connection = 'connecting'
      }
      this.onChange()
    }

    this.peers.set(id, peer)
    this.onChange()
    return peer
  }

  private closePeer(id: string) {
    const peer = this.peers.get(id)
    if (!peer) return
    this.peers.delete(id)
    peer.pc.onicecandidate = null
    peer.pc.ontrack = null
    peer.pc.onconnectionstatechange = null
    peer.pc.close()
    this.onChange()
  }

  private async attachLocalTracks(pc: RTCPeerConnection) {
    await Promise.all(
      pc.getTransceivers().map((tx) => {
        tx.direction = 'sendrecv'
        const track = tx.receiver.track.kind === 'audio' ? this.micTrack : this.cameraTrack
        return tx.sender.replaceTrack(track)
      }),
    )
  }

  private async replaceVideoTrack(track: MediaStreamTrack | null) {
    const jobs: Promise<void>[] = []
    for (const { pc } of this.peers.values()) {
      for (const tx of pc.getTransceivers()) {
        if (tx.receiver.track.kind === 'video' && tx.direction === 'sendrecv') jobs.push(tx.sender.replaceTrack(track))
      }
    }
    await Promise.allSettled(jobs)
  }

  private async call(id: string, remoteSession: string) {
    const peer = this.createPeer(id, remoteSession)
    peer.pc.addTransceiver('audio', { direction: 'sendrecv' })
    peer.pc.addTransceiver('video', { direction: 'sendrecv' })
    await this.attachLocalTracks(peer.pc)
    await peer.pc.setLocalDescription(await peer.pc.createOffer())
    const offer = peer.pc.localDescription
    if (offer) this.send(id, remoteSession, 'offer', { type: offer.type, sdp: offer.sdp })
  }

  private async flushCandidates(peer: Peer) {
    const list = peer.pending
    peer.pending = []
    for (const candidate of list) await peer.pc.addIceCandidate(candidate).catch(() => {})
  }

  private async handleSignal(data: DocumentData) {
    if (this.closed || data.toSession !== this.sessionId) return
    const from = data.from as string
    const fromSession = data.fromSession as string
    const type = data.type as SignalType
    let body: unknown
    try {
      body = JSON.parse(data.payload)
    } catch {
      return
    }

    let peer = this.peers.get(from)

    if (type === 'offer') {
      if (peer && peer.remoteSession !== fromSession) {
        this.closePeer(from)
        peer = undefined
      }
      if (!peer) peer = this.createPeer(from, fromSession)
      await peer.pc.setRemoteDescription(body as RTCSessionDescriptionInit)
      await this.attachLocalTracks(peer.pc)
      await peer.pc.setLocalDescription(await peer.pc.createAnswer())
      const answer = peer.pc.localDescription
      if (answer) this.send(from, fromSession, 'answer', { type: answer.type, sdp: answer.sdp })
      await this.flushCandidates(peer)
      return
    }

    if (type === 'answer') {
      if (!peer || peer.remoteSession !== fromSession || peer.pc.signalingState !== 'have-local-offer') return
      await peer.pc.setRemoteDescription(body as RTCSessionDescriptionInit)
      await this.flushCandidates(peer)
      return
    }

    if (type === 'candidate') {
      const candidate = body as RTCIceCandidateInit
      if (peer && peer.remoteSession === fromSession) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(candidate).catch(() => {})
        else peer.pending.push(candidate)
      } else {
        const key = `${from}:${fromSession}`
        const list = this.earlyCandidates.get(key) ?? []
        list.push(candidate)
        this.earlyCandidates.set(key, list)
      }
    }
  }

  private send(to: string, toSession: string, type: SignalType, payload: unknown) {
    if (this.closed) return
    addDoc(collection(this.db, `${this.base}/signals`), {
      from: this.uid,
      to,
      fromSession: this.sessionId,
      toSession,
      type,
      payload: JSON.stringify(payload),
      ts: serverTimestamp(),
    }).catch((err) => console.error('[voice] signal send failed', err))
  }
}
