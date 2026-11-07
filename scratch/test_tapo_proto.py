import subprocess, time, urllib.request, threading

def read_output(proc):
    for line in iter(proc.stdout.readline, b''):
        print(line.decode(errors='replace'), end='')

# Write test config for go2rtc
cfg = """
api:
  listen: "127.0.0.1:1985"
log:
  level: trace
streams:
  test_tapo_cloud1: tapo://%40NiaC_9206@192.168.254.117
  test_tapo_cloud2: tapo://admin:%40NiaC_9206@192.168.254.117
  test_tapo_cloud3: tapo://TapoC211C4E2:%40NiaC_9206@192.168.254.117
"""
with open("scratch/test_tapo_proto.yaml", "w") as f:
    f.write(cfg)

proc = subprocess.Popen(
    ['.\\bin\\go2rtc.exe', '-c', 'scratch\\test_tapo_proto.yaml'],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT
)

t = threading.Thread(target=read_output, args=(proc,), daemon=True)
t.start()

time.sleep(1.0)
for stream_name in ["test_tapo_cloud1", "test_tapo_cloud2", "test_tapo_cloud3"]:
    print(f"\n--- Testing {stream_name} ---")
    try:
        urllib.request.urlopen(f"http://127.0.0.1:1985/api/stream.mp4?src={stream_name}", timeout=4)
        print("Success on", stream_name)
    except Exception as e:
        print("Error on", stream_name, ":", e)
    time.sleep(1.5)

proc.terminate()
try:
    proc.wait(2)
except:
    proc.kill()
