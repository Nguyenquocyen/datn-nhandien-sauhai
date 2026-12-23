@echo off
setlocal
cd /d "%~dp0"

set "APP_PORT=8000"
set "OPEN_BROWSER=1"
set "XAMPP_HOME=D:\ungdunghoc\xampp"
if not exist "%XAMPP_HOME%\mysql_start.bat" if exist "C:\xampp\mysql_start.bat" set "XAMPP_HOME=C:\xampp"

if /I "%~1"=="--app" goto mode_app
if /I "%~1"=="--no-browser" set "OPEN_BROWSER=0"
if not "%~1"=="" if /I not "%~1"=="--no-browser" set "APP_PORT=%~1"

echo ============================================================
echo   AGROSCAN AI - KHOI DONG LOCAL (http://127.0.0.1:%APP_PORT%)
echo   (Che do du phong khong can Internet / Cloudflare Tunnel)
echo ============================================================
echo.

REM [1/3] Kiem tra moi truong Python (.venv) va thu vien
echo [1/3] Kiem tra moi truong Python (.venv)...
if not exist ".venv\Scripts\python.exe" (
    echo [LOI] Khong tim thay moi truong ao .venv\Scripts\python.exe
    echo Hay tao .venv bang Python 3.11 va cai thu vien trong Code\requirements.txt
    pause
    exit /b 1
)

".venv\Scripts\python.exe" -c "import sys; assert sys.version_info[:2] == (3, 11); import fastapi, uvicorn, sqlalchemy, pymysql, torch, ultralytics" >nul 2>&1
if errorlevel 1 (
    echo [LOI] .venv phai dung Python 3.11 va du thu vien bat buoc.
    echo Chay lenh: .venv\Scripts\python.exe -m pip install -r Code\requirements.txt
    pause
    exit /b 1
)
echo       OK - Python 3.11 va thu vien day du.

REM [2/3] Kiem tra & tu dong khoi dong MariaDB (XAMPP)
echo [2/3] Kiem tra Co so du lieu MariaDB...
call :check_database
if not errorlevel 1 goto database_ready

if not exist "%XAMPP_HOME%\mysql_start.bat" (
    echo [LOI] MariaDB chua chay va khong tim thay %XAMPP_HOME%\mysql_start.bat
    echo Hay mo XAMPP Control Panel va bam Start cho MySQL, sau do chay lai file nay.
    pause
    exit /b 1
)

echo       MariaDB chua chay - dang tu dong khoi dong XAMPP MariaDB...
start "AgroScan AI - MariaDB (Khong tat)" cmd /k ""%XAMPP_HOME%\mysql_start.bat""
set "WAIT_COUNT=0"

:wait_for_database
call :check_database
if not errorlevel 1 goto database_ready
set /a WAIT_COUNT+=1
if %WAIT_COUNT% GEQ 30 goto database_timeout
ping 127.0.0.1 -n 3 >nul
goto wait_for_database

:database_ready
echo       OK - MariaDB da san sang.

REM [3/3] Kiem tra & khoi dong FastAPI Local
echo [3/3] Kiem tra Web App FastAPI (cong %APP_PORT%)...
call :check_app
if not errorlevel 1 goto app_ready

echo       Dang khoi dong FastAPI Local (YOLO11s + DSS)...
start "AgroScan AI - FastAPI Local (Khong tat)" cmd /k ""%~nx0" --app %APP_PORT%"
set "WAIT_COUNT=0"

:wait_for_app
call :check_app
if not errorlevel 1 goto app_ready
set /a WAIT_COUNT+=1
if %WAIT_COUNT% GEQ 30 goto app_timeout
ping 127.0.0.1 -n 3 >nul
goto wait_for_app

:app_ready
echo       OK - FastAPI da san sang tai http://127.0.0.1:%APP_PORT%

if "%OPEN_BROWSER%"=="1" (
    start "" "http://127.0.0.1:%APP_PORT%"
)

echo.
echo ============================================================
echo   HOAN TAT! WEB APP LOCAL DA SAN SANG
echo   - Truy cap : http://127.0.0.1:%APP_PORT%
echo.
echo   LUU Y: Giu cua so FastAPI Local (va MariaDB) mo
echo          trong suot thoi gian su dung / bao ve.
echo ============================================================
echo.
ping 127.0.0.1 -n 4 >nul
exit /b 0

REM ============================================================
REM CHE DO CON: CHAY FASTAPI LOCAL (--app)
REM ============================================================
:mode_app
if not "%~2"=="" set "APP_PORT=%~2"
title AgroScan AI - FastAPI Local (http://127.0.0.1:%APP_PORT%)
echo Dang chay AgroScan AI FastAPI Local tai http://127.0.0.1:%APP_PORT% ...
".venv\Scripts\python.exe" -m uvicorn Code.main:app --host 127.0.0.1 --port %APP_PORT%
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" (
    echo.
    echo [LOI] FastAPI da dung voi ma loi %APP_EXIT%.
    pause
)
exit /b %APP_EXIT%

REM ============================================================
REM CAC HAM KIEM TRA NOI BO
REM ============================================================
:check_database
".venv\Scripts\python.exe" -c "from Code.database import engine; c = engine.connect(); c.close()" >nul 2>&1
exit /b %errorlevel%

:check_app
".venv\Scripts\python.exe" -c "import json, urllib.request; r = urllib.request.urlopen('http://127.0.0.1:%APP_PORT%/health', timeout=2); assert json.load(r)['status'] == 'ok'" >nul 2>&1
exit /b %errorlevel%

:database_timeout
echo [LOI] MariaDB khong san sang sau 60 giay.
echo Hay kiem tra cua so MariaDB hoac file mysql_error.log trong XAMPP.
pause
exit /b 1

:app_timeout
echo [LOI] FastAPI khong san sang sau 60 giay.
echo Hay kiem tra cua so FastAPI Local de xem thong bao loi.
pause
exit /b 1
