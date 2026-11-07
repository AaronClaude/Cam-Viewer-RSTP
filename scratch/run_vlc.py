import subprocess, sys

vlc = r"C:\Program Files\VideoLAN\VLC\vlc.exe"
# Let's run VLC and capture output
cmd = [
    vlc,
    "-I", "rc",
    "-vvv",
    "--no-audio",
    "--no-video",
    "rtsp://TapoC211C4E2:%40NiaC_9206@192.168.254.117:554/stream1",
    "vlc://quit"
]

proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
try:
    stdout, _ = proc.communicate(timeout=6)
    print("VLC output lines count:", len(stdout.splitlines()))
    for line in stdout.splitlines():
        if any(w in line.lower() for w in ["rtsp", "auth", "digest", "401", "describe", "live555"]):
            print(line)
except subprocess.TimeoutExpired:
    proc.kill()
    print("Timeout")
