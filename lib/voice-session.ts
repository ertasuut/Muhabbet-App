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
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
]
const STALE_MS = 90_000
const HEARTBEAT_MS = 25_000
const RETRY_MS = 1_500
const CONNECT_TIMEOUT_MS = 6_000

const SLOT_SCREEN_VIDEO = 2
const SLOT_SCREEN_AUDIO = 3

export type PeerConnectionState = 'connecting' | 'connected' | 'failed'

export type MediaFlags = { muted: boolean; deafened: boolean; camera: boolean }

export type VoiceDeviceOptions = {
  audioInputId?: string
  videoInputId?: string
  echoCancellation?: boolean
  noiseSuppression?: boolean
  autoGainControl?: boolean
  stealth?: boolean
}

export type ScreenQuality = 'detail' | 'motion'

export type ScreenState = {
  sharing: boolean
  paused: boolean
  audio: boolean
  hasAudio: boolean
  blocked: string[]
  quality: ScreenQuality
}

export type RemoteParticipant = MediaFlags & {
  uid: string
  stream: MediaStream | null
  connection: PeerConnectionState
  screen: boolean
  screenAudio: boolean
  screenPaused: boolean
  screenBlocked: string[]
  screenStream: MediaStream | null
}

type Peer = {
  pc: RTCPeerConnection
  remoteSession: string
  stream: MediaStream
  screenStream: MediaStream
  pending: RTCIceCandidateInit[]
  outgoingCandidates: RTCIceCandidateInit[]
  offerSent: boolean
  connection: PeerConnectionState
  timeout: ReturnType<typeof setTimeout> | null
}

type RemoteMeta = MediaFlags & {
  sessionId: string
  screen: boolean
  screenAudio: boolean
  screenPaused: boolean
  screenBlocked: string[]
}

type SignalType = 'offer' | 'answer' | 'candidate'

export function screenShareSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

export class VoiceSession {
  readonly sessionId = crypto.randomUUID()
  cameraStream: MediaStream | null = null
  screenStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private peers = new Map<string, Peer>()
  private earlyCandidates = new Map<string, RTCIceCandidateInit[]>()
  private remote = new Map<string, RemoteMeta>()
  private unsubs: Unsubscribe[] = []
  private heartbeat: ReturnType<typeof setInterval> | null = null
  private queue: Promise<void> = Promise.resolve()
  private closed = false
  private flags: MediaFlags
  private screenPaused = false
  private screenAudioOn = true
  private screenBlocked: string[] = []
  private screenQuality: ScreenQuality = 'detail'

  constructor(
    private readonly db: Firestore,
    private readonly uid: string,
    private readonly base: string,
    private readonly onChange: () => void,
    private readonly deviceOptions: VoiceDeviceOptions = {},
  ) {
    this.flags =
      this.deviceOptions.stealth === true
        ? { muted: true, deafened: false, camera: false }
        : { muted: false, deafened: false, camera: false }
  }

  get isStealth() {
    return this.deviceOptions.stealth === true
  }

  get localStream() {
    return this.isStealth ? null : this.micStream
  }

  private get micTrack() {
    return this.isStealth ? null : (this.micStream?.getAudioTracks()[0] ?? null)
  }

  private get cameraTrack() {
    return this.isStealth ? null : (this.cameraStream?.getVideoTracks()[0] ?? null)
  }

  private get screenVideoTrack() {
    return this.isStealth ? null : (this.screenStream?.getVideoTracks()[0] ?? null)
  }

  private get screenAudioTrack() {
    return this.isStealth ? null : (this.screenStream?.getAudioTracks()[0] ?? null)
  }

  private get ownDoc() {
    return doc(this.db, `${this.base}/voice/${this.uid}`)
  }

  private docFlags() {
    return {
      ...this.flags,
      screen: !!this.screenStream,
      screenAudio: !!this.screenAudioTrack && this.screenAudioOn,
      screenPaused: this.screenPaused,
      screenBlocked: [...this.screenBlocked],
    }
  }

  private publish() {
    if (!this.isStealth && !this.closed && this.micStream) {
      updateDoc(this.ownDoc, this.docFlags()).catch(() => {})
    }
    this.onChange()
  }

  async start() {
    if (this.isStealth) {
      this.flags = { muted: true, deafened: this.flags.deafened, camera: false }
    } else {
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

      await setDoc(this.ownDoc, { sessionId: this.sessionId, ...this.docFlags(), lastSeen: serverTimestamp() })
      this.heartbeat = setInterval(() => {
        updateDoc(this.ownDoc, { lastSeen: serverTimestamp() }).catch(() => {})
      }, HEARTBEAT_MS)
    }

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
    this.screenStream?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    this.micStream = null
    this.cameraStream = null
    this.screenStream = null
    if (!this.isStealth) {
      deleteDoc(this.ownDoc).catch(() => {})
    }
  }

  async update(next: MediaFlags) {
    if (this.isStealth) {
      this.flags = { muted: true, deafened: next.deafened, camera: false }
      this.onChange()
      return
    }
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
      await this.replaceSlot(1, this.cameraTrack)
    } else if (!next.camera && this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop())
      this.cameraStream = null
      await this.replaceSlot(1, null)
    }

    this.publish()
  }

  screenState(): ScreenState {
    return {
      sharing: !!this.screenStream,
      paused: this.screenPaused,
      audio: this.screenAudioOn,
      hasAudio: !!this.screenAudioTrack,
      blocked: [...this.screenBlocked],
      quality: this.screenQuality,
    }
  }

  private async requestDisplay(): Promise<MediaStream | null> {
    if (!screenShareSupported()) {
      throw new Error('Bu tarayıcı ekran paylaşımını desteklemiyor. Bilgisayarda güncel Chrome, Edge ya da Firefox kullan.')
    }
    const options = {
      video: {
        frameRate: { ideal: 30, max: 60 },
        width: { ideal: 1920, max: 2560 },
        height: { ideal: 1080, max: 1440 },
        cursor: 'always',
      },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
      surfaceSwitching: 'include',
      selfBrowserSurface: 'exclude',
    } as DisplayMediaStreamOptions
    try {
      return await navigator.mediaDevices.getDisplayMedia(options)
    } catch (err) {
      const name = (err as { name?: string }).name
      if (name === 'NotAllowedError' || name === 'AbortError') return null
      throw new Error('Ekran paylaşımı başlatılamadı. Tarayıcı izinlerini kontrol et.')
    }
  }

  private adoptScreen(stream: MediaStream) {
    const video = stream.getVideoTracks()[0]
    if (video) {
      ;(video as MediaStreamTrack & { contentHint?: string }).contentHint = this.screenQuality === 'detail' ? 'detail' : 'motion'
      video.onended = () => {
        if (this.screenStream === stream) void this.stopScreen()
      }
    }
    this.screenStream = stream
  }

  private releaseScreen(stream: MediaStream | null) {
    stream?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
  }

  async startScreen(): Promise<boolean> {
    if (this.isStealth || this.closed || this.screenStream) return !!this.screenStream
    const stream = await this.requestDisplay()
    if (!stream) return false
    if (this.closed) {
      this.releaseScreen(stream)
      return false
    }
    this.screenPaused = false
    this.adoptScreen(stream)
    await this.applyScreenTracks()
    this.publish()
    return true
  }

  async stopScreen() {
    const stream = this.screenStream
    if (!stream) return
    this.screenStream = null
    this.screenPaused = false
    this.releaseScreen(stream)
    await this.applyScreenTracks()
    this.publish()
  }

  async changeScreenSource(): Promise<boolean> {
    if (this.isStealth || !this.screenStream) return false
    const stream = await this.requestDisplay()
    if (!stream) return false
    if (this.closed || !this.screenStream) {
      this.releaseScreen(stream)
      return false
    }
    const old = this.screenStream
    this.adoptScreen(stream)
    this.releaseScreen(old)
    await this.applyScreenTracks()
    this.publish()
    return true
  }

  async togglePauseScreen() {
    if (!this.screenStream) return
    this.screenPaused = !this.screenPaused
    this.applyScreenEnabled()
    this.publish()
  }

  setScreenAudio(on: boolean) {
    this.screenAudioOn = on
    this.applyScreenEnabled()
    this.publish()
  }

  async setViewerBlocked(uid: string, blocked: boolean) {
    const set = new Set(this.screenBlocked)
    if (blocked) set.add(uid)
    else set.delete(uid)
    this.screenBlocked = [...set].slice(0, 50)
    await this.applyScreenTracks()
    this.publish()
  }

  setScreenQuality(quality: ScreenQuality) {
    this.screenQuality = quality
    const video = this.screenVideoTrack
    if (video) {
      ;(video as MediaStreamTrack & { contentHint?: string }).contentHint = quality === 'detail' ? 'detail' : 'motion'
    }
    for (const { pc } of this.peers.values()) void this.tuneScreen(pc)
    this.onChange()
  }

  private applyScreenEnabled() {
    const video = this.screenVideoTrack
    if (video) video.enabled = !this.screenPaused
    const audio = this.screenAudioTrack
    if (audio) audio.enabled = this.screenAudioOn && !this.screenPaused
  }

  private async applyScreenTracks() {
    this.applyScreenEnabled()
    const jobs: Promise<unknown>[] = []
    for (const [id, { pc }] of this.peers) {
      const tracks = this.slotTracks(id)
      const txs = pc.getTransceivers()
      for (const slot of [SLOT_SCREEN_VIDEO, SLOT_SCREEN_AUDIO]) {
        const tx = txs[slot]
        if (!tx) continue
        jobs.push(
          tx.sender.replaceTrack(tracks[slot] ?? null).then(() => (slot === SLOT_SCREEN_VIDEO ? this.tuneScreen(pc) : undefined)),
        )
      }
    }
    await Promise.allSettled(jobs)
  }

  private async tuneScreen(pc: RTCPeerConnection) {
    const tx = pc.getTransceivers()[SLOT_SCREEN_VIDEO]
    if (!tx || !tx.sender.track) return
    try {
      const params = tx.sender.getParameters()
      if (!params.encodings || params.encodings.length === 0) return
      params.encodings[0].maxBitrate = 4_000_000
      params.encodings[0].maxFramerate = this.screenQuality === 'motion' ? 60 : 30
      ;(params as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference =
        this.screenQuality === 'detail' ? 'maintain-resolution' : 'maintain-framerate'
      await tx.sender.setParameters(params)
    } catch {}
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
        screen: meta.screen,
        screenAudio: meta.screenAudio,
        screenPaused: meta.screenPaused,
        screenBlocked: meta.screenBlocked,
        screenStream: peer && meta.screen ? peer.screenStream : null,
      }
    })
  }

  private applyMicEnabled() {
    const track = this.micTrack
    if (track) track.enabled = !this.isStealth && !this.flags.muted && !this.flags.deafened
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
        screen: data.screen === true,
        screenAudio: data.screenAudio === true,
        screenPaused: data.screenPaused === true,
        screenBlocked: Array.isArray(data.screenBlocked)
          ? (data.screenBlocked as unknown[]).filter((x): x is string => typeof x === 'string')
          : [],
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
      if (this.peers.has(id) || (!this.isStealth && this.uid > id)) continue
      await this.call(id, meta.sessionId)
    }
  }

  private scheduleRetry(id: string) {
    if (this.closed) return
    if (this.isStealth || this.uid < id) {
      setTimeout(() => this.enqueue(() => this.reconcile()), RETRY_MS)
    }
  }

  private createPeer(id: string, remoteSession: string, needsOfferFirst: boolean) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const key = `${id}:${remoteSession}`
    const peer: Peer = {
      pc,
      remoteSession,
      stream: new MediaStream(),
      screenStream: new MediaStream(),
      pending: this.earlyCandidates.get(key) ?? [],
      outgoingCandidates: [],
      offerSent: !needsOfferFirst,
      connection: 'connecting',
      timeout: null,
    }
    this.earlyCandidates.delete(key)

    peer.timeout = setTimeout(() => {
      if (this.peers.get(id) !== peer || peer.connection === 'connected') return
      this.closePeer(id)
      this.scheduleRetry(id)
    }, CONNECT_TIMEOUT_MS)

    pc.onicecandidate = (e) => {
      if (!e.candidate) return
      const json = e.candidate.toJSON()
      if (!peer.offerSent) {
        peer.outgoingCandidates.push(json)
        return
      }
      void this.send(id, remoteSession, 'candidate', json)
    }
    pc.ontrack = (e) => {
      const slot = pc.getTransceivers().indexOf(e.transceiver)
      if (slot >= SLOT_SCREEN_VIDEO) {
        peer.screenStream = new MediaStream([...peer.screenStream.getTracks(), e.track])
      } else {
        peer.stream = new MediaStream([...peer.stream.getTracks(), e.track])
      }
      this.onChange()
    }
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return
      const state = pc.connectionState
      if (state === 'connected') {
        if (peer.timeout) {
          clearTimeout(peer.timeout)
          peer.timeout = null
        }
        peer.connection = 'connected'
        void this.tuneScreen(pc)
      } else if (state === 'failed' || state === 'disconnected') {
        peer.connection = 'failed'
        this.closePeer(id)
        this.scheduleRetry(id)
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
    if (peer.timeout) clearTimeout(peer.timeout)
    peer.pc.onicecandidate = null
    peer.pc.ontrack = null
    peer.pc.onconnectionstatechange = null
    peer.pc.close()
    this.onChange()
  }

  private slotTracks(peerId: string): (MediaStreamTrack | null)[] {
    if (this.isStealth) return [null, null, null, null]
    const blocked = this.screenBlocked.includes(peerId)
    return [
      this.micTrack,
      this.cameraTrack,
      blocked ? null : this.screenVideoTrack,
      blocked ? null : this.screenAudioTrack,
    ]
  }

  private async attachLocalTracks(pc: RTCPeerConnection, peerId: string) {
    const tracks = this.slotTracks(peerId)
    await Promise.all(
      pc.getTransceivers().map((tx, i) => {
        tx.direction = this.isStealth ? 'recvonly' : 'sendrecv'
        return tx.sender.replaceTrack(tracks[i] ?? null)
      }),
    )
  }

  private async replaceSlot(slot: number, track: MediaStreamTrack | null) {
    if (this.isStealth) return
    const jobs: Promise<void>[] = []
    for (const { pc } of this.peers.values()) {
      const tx = pc.getTransceivers()[slot]
      if (tx && tx.direction === 'sendrecv') jobs.push(tx.sender.replaceTrack(track))
    }
    await Promise.allSettled(jobs)
  }

  private async call(id: string, remoteSession: string) {
    const peer = this.createPeer(id, remoteSession, true)
    const dir: RTCRtpTransceiverDirection = this.isStealth ? 'recvonly' : 'sendrecv'
    peer.pc.addTransceiver('audio', { direction: dir })
    peer.pc.addTransceiver('video', { direction: dir })
    peer.pc.addTransceiver('video', { direction: dir })
    peer.pc.addTransceiver('audio', { direction: dir })
    await this.attachLocalTracks(peer.pc, id)
    await peer.pc.setLocalDescription(await peer.pc.createOffer())
    const offer = peer.pc.localDescription
    if (offer) {
      await this.send(id, remoteSession, 'offer', { type: offer.type, sdp: offer.sdp })
      peer.offerSent = true
      const buffered = peer.outgoingCandidates
      peer.outgoingCandidates = []
      for (const candidate of buffered) {
        void this.send(id, remoteSession, 'candidate', candidate)
      }
    }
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
      if (!peer) peer = this.createPeer(from, fromSession, false)
      await peer.pc.setRemoteDescription(body as RTCSessionDescriptionInit)
      await this.attachLocalTracks(peer.pc, from)
      await peer.pc.setLocalDescription(await peer.pc.createAnswer())
      const answer = peer.pc.localDescription
      if (answer) await this.send(from, fromSession, 'answer', { type: answer.type, sdp: answer.sdp })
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

  private async send(to: string, toSession: string, type: SignalType, payload: unknown) {
    if (this.closed) return
    await addDoc(collection(this.db, `${this.base}/signals`), {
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
