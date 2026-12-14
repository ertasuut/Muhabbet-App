@echo off
set "STARTDIR=%~dp0."
wt.exe -w new new-tab -p "Windows PowerShell" -d "%STARTDIR%" ; new-tab -p "Windows PowerShell" -d "%STARTDIR%" powershell.exe -NoExit -Command "pnpm dev"