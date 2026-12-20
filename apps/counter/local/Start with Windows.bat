@echo off
rem Opens the counter by itself when this PC starts. Run once on the salon PC. To stop it, delete "Elite Vogue Counter" from the Startup folder (Win+R, shell:startup).
powershell -NoProfile -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\Elite Vogue Counter.lnk'); $s.TargetPath = '%~dp0Elite Vogue Counter.bat'; $s.WorkingDirectory = '%~dp0'; $s.WindowStyle = 7; $s.Save()"
if errorlevel 1 (echo Could not set it up. & pause & exit /b 1)
echo The counter will now open by itself when this PC starts.
pause
