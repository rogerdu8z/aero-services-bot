' Lance sync-cheats.ps1 sans aucune fenetre (tache planifiee AeroCheatSync).
' wscript.exe est en subsystem GUI : aucune console n'est creee, PowerShell
' est demarre avec SW_HIDE (style 0) et node herite de la console cachee.
Option Explicit
Dim sh, fso, scriptsDir, rootDir
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptsDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptsDir)
sh.CurrentDirectory = rootDir
sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & scriptsDir & "\sync-cheats.ps1""", 0, False
