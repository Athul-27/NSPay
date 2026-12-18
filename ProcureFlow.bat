@echo off
title ProcureFlow Launcher
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0launcher.ps1"
if errorlevel 1 pause