@echo off
title DESTINOFY Indoor Positioning Engine Server
cd /d "c:\Users\Evo\Downloads\destinofy"
echo Starting DESTINOFY Server...
call .venv\Scripts\activate.bat
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
pause
