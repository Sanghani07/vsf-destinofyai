import subprocess
import os

def start_server():
    cwd = r"c:\Users\Evo\Downloads\destinofy"
    DETACHED_PROCESS = 0x00000008
    
    # Spawn cmd.exe /c run_server.bat as a detached process
    p = subprocess.Popen(
        ["cmd.exe", "/c", "run_server.bat"],
        cwd=cwd,
        creationflags=DETACHED_PROCESS,
        close_fds=True
    )
    print(f"Detached server process started with PID: {p.pid}")

if __name__ == "__main__":
    start_server()
