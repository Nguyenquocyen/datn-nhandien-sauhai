@echo off
setlocal
cd /d "%~dp0"

set "APP_PORT=8000"
set "TUNNEL_NAME=quocyen-local"
set "TUNNEL_CONFIG=%USERPROFILE%\.cloudflared\config.yml"
set "XAMPP_HOME=D:\ungdunghoc\xampp"
if not exist "%XAMPP_HOME%\mysql_start.bat" if exist "C:\xampp\mysql_start.bat" set "XAMPP_HOME=C:\xampp"

if /I "%~1"=="--app" goto mode_app
if /I "%~1"=="--tunnel" goto mode_tunnel
if not "%~1"=="" set "APP_PORT=%~1"

echo ============================================================
echo   AGROSCAN AI - KHOI DONG HE THONG (https://quocyen.cv)
echo ============================================================
echo.

REM [1/4] Kiem tra moi truong Python (.venv) va thu vien
echo [1/4] Kiem tra moi truong Python (.venv)...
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

REM [2/4] Kiem tra & tu dong khoi dong MariaDB (XAMPP)
echo [2/4] Kiem tra Co so du lieu MariaDB...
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

REM [3/4] Kiem tra & khoi dong FastAPI Web App
echo [3/4] Kiem tra Web App FastAPI (cong %APP_PORT%)...
call :check_app
if not errorlevel 1 goto app_ready

echo       Dang khoi dong FastAPI (YOLO11s + DSS)...
start "AgroScan AI - FastAPI (Khong tat)" cmd /k ""%~nx0" --app %APP_PORT%"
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

REM [4/4] Kiem tra & khoi dong Cloudflare Tunnel (quocyen.cv)
echo [4/4] Kiem tra Cloudflare Tunnel (%TUNNEL_NAME%)...
tasklist /FI "IMAGENAME eq cloudflared.exe" 2>nul | find /I "cloudflared.exe" >nul
if not errorlevel 1 (
    echo       OK - Cloudflare Tunnel dang chay san.
    goto all_ready
)

call :find_cloudflared
if errorlevel 1 (
    echo [LOI] Khong tim thay cloudflared.exe tren may.
    echo Hay kiem tra lai cai dat Cloudflare Tunnel.
    pause
    exit /b 1
)

if not exist "%TUNNEL_CONFIG%" (
    echo [LOI] Khong tim thay file cau hinh tunnel:
    echo       %TUNNEL_CONFIG%
    pause
    exit /b 1
)

echo       Dang mo Cloudflare Tunnel cho https://quocyen.cv ...
start "AgroScan AI - Cloudflare Tunnel quocyen.cv (Khong tat)" cmd /k ""%~nx0" --tunnel"
set "WAIT_COUNT=0"

:wait_for_tunnel
ping 127.0.0.1 -n 2 >nul
tasklist /FI "IMAGENAME eq cloudflared.exe" 2>nul | find /I "cloudflared.exe" >nul
if not errorlevel 1 goto tunnel_ready
set /a WAIT_COUNT+=1
if %WAIT_COUNT% GEQ 10 goto tunnel_timeout
goto wait_for_tunnel

:tunnel_ready
echo       OK - Cloudflare Tunnel da ket noi.

:all_ready
echo.
echo ============================================================
echo   HOAN TAT! HE THONG DA SAN SANG
echo   - Noi bo (Local) : http://127.0.0.1:%APP_PORT%
echo   - Internet       : https://quocyen.cv
echo.
echo   LUU Y: Giu cac cua so FastAPI, Tunnel (va MariaDB) mo
echo          trong suot thoi gian su dung / bao ve.
echo ============================================================
echo.
ping 127.0.0.1 -n 4 >nul
exit /b 0

REM ============================================================
REM CHE DO CON: CHAY FASTAPI (--app)
REM ============================================================
:mode_app
if not "%~2"=="" set "APP_PORT=%~2"
title AgroScan AI - FastAPI (http://127.0.0.1:%APP_PORT%)
echo Dang chay AgroScan AI FastAPI tai http://127.0.0.1:%APP_PORT% ...
".venv\Scripts\python.exe" -m uvicorn Code.main:app --host 127.0.0.1 --port %APP_PORT%
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" (
    echo.
    echo [LOI] FastAPI da dung voi ma loi %APP_EXIT%.
    pause
)
exit /b %APP_EXIT%

REM ============================================================
REM CHE DO CON: CHAY CLOUDFLARE TUNNEL (--tunnel)
REM ============================================================
:mode_tunnel
title AgroScan AI - Cloudflare Tunnel (https://quocyen.cv)
call :find_cloudflared
if errorlevel 1 (
    echo [LOI] Khong tim thay cloudflared.exe.
    pause
    exit /b 1
)
echo Dang chay Cloudflare Tunnel (%TUNNEL_NAME%): https://quocyen.cv -^> http://127.0.0.1:%APP_PORT% ...
"%CLOUDFLARED_EXE%" tunnel run %TUNNEL_NAME%
set "TUNNEL_EXIT=%ERRORLEVEL%"
if not "%TUNNEL_EXIT%"=="0" (
    echo.
    echo [LOI] Cloudflare Tunnel da dung voi ma loi %TUNNEL_EXIT%.
    pause
)
exit /b %TUNNEL_EXIT%

REM ============================================================
REM CAC HAM KIEM TRA NOI BO
REM ============================================================
:find_cloudflared
set "CLOUDFLARED_EXE="
if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" set "CLOUDFLARED_EXE=C:\Program Files (x86)\cloudflared\cloudflared.exe"
if not defined CLOUDFLARED_EXE if exist "C:\Program Files\cloudflared\cloudflared.exe" set "CLOUDFLARED_EXE=C:\Program Files\cloudflared\cloudflared.exe"
if not defined CLOUDFLARED_EXE (
    for /f "delims=" %%I in ('where cloudflared 2^>nul') do (
        if not defined CLOUDFLARED_EXE set "CLOUDFLARED_EXE=%%I"
    )
)
if not defined CLOUDFLARED_EXE exit /b 1
exit /b 0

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
echo Hay kiem tra cua so FastAPI de xem thong bao loi.
pause
exit /b 1

:tunnel_timeout
echo [CANH BAO] cloudflared.exe chua thay chay sau 10 giay.
echo Hay kiem tra cua so Cloudflare Tunnel de xem thong bao loi.
pause
exit /b 1
