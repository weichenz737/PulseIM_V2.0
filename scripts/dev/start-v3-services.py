#!/usr/bin/env python3
"""Start the existing, persistent 3.0 sandbox without tying servers to a terminal."""
from pathlib import Path
import json, os, secrets, shutil, socket, subprocess, time, urllib.request

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / '.local'
LOCAL.mkdir(exist_ok=True)

def run(args):
    return subprocess.check_output(args, text=True).strip()

def listening(port):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=.3):
            return True
    except OSError:
        return False

def wait_for(check, description, seconds=40):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except Exception:
            pass
        time.sleep(.5)
    raise SystemExit(f'{description} did not become ready; inspect .local/v3-service-*.log')

def spawn(name, args, cwd, extra_env):
    with (LOCAL / f'v3-service-{name}.log').open('ab') as output:
        return subprocess.Popen(args, cwd=cwd, env={**os.environ, **extra_env}, stdin=subprocess.DEVNULL,
                                stdout=output, stderr=subprocess.STDOUT, close_fds=True,
                                start_new_session=True).pid

# Never initialize a replacement database here. Missing data containers require an explicit restore.
for name in ['pulse-v3-postgres', 'pulse-v3-redis', 'pulse-v3-minio-snapshot']:
    try:
        if run(['docker', 'inspect', '--format', '{{.State.Running}}', name]) != 'true':
            subprocess.check_call(['docker', 'start', name], stdout=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        raise SystemExit(f'{name} is missing. Restore the 3.0 sandbox first; no database was overwritten.')
wait_for(lambda: run(['docker', 'exec', 'pulse-v3-postgres', 'pg_isready', '-U', 'postgres']).endswith('accepting connections'), 'PostgreSQL')
wait_for(lambda: run(['docker', 'exec', 'pulse-v3-redis', 'redis-cli', 'PING']) == 'PONG', 'Redis')
wait_for(lambda: urllib.request.urlopen('http://127.0.0.1:19997/minio/health/live', timeout=2).status == 200, 'MinIO')

java_home = os.environ.get('JAVA_HOME', '')
if not java_home and Path('/usr/libexec/java_home').exists():
    java_home = run(['/usr/libexec/java_home', '-v', '21'])
java = str(Path(java_home) / 'bin/java') if java_home else shutil.which('java')
node = shutil.which('node')
if not java or not node:
    raise SystemExit('Java 21 and Node.js are required.')
secret_file = LOCAL / 'v3-runtime/jwt-secret'
secret_file.parent.mkdir(parents=True, exist_ok=True)
if not secret_file.exists():
    with secret_file.open('x') as output:
        os.chmod(secret_file, 0o600)
        output.write(secrets.token_urlsafe(48))
common = dict(JWT_SECRET=secret_file.read_text().strip(), DB_HOST='127.0.0.1', DB_PORT='15443', DB_NAME='pulse_v3_native', DB_USER='postgres',
              DB_PASSWORD=os.environ.get('PULSE_V3_DB_PASSWORD', 'v3-test-only'), REDIS_HOST='127.0.0.1', REDIS_PORT='16393')
services = [
    ('api', 18083, [java, '-jar', str(ROOT / 'backend/pulse-api/target/pulse-api-1.0.0-SNAPSHOT.jar')], ROOT,
     {**common, 'SERVER_PORT': '18083', 'SCHEMA_FAIL_FAST': 'true', 'PULSE_UPLOAD_DIR': str(LOCAL / 'v3-runtime/uploads'),
      'MINIO_ENDPOINT': 'http://127.0.0.1:19997', 'MYBATIS_PLUS_CONFIGURATION_LOG_IMPL': 'org.apache.ibatis.logging.nologging.NoLoggingImpl'}),
    ('im', 19013, [java, '-jar', str(ROOT / 'backend/pulse-im-server/target/pulse-im-server-1.0.0-SNAPSHOT.jar')], ROOT,
     {**common, 'IM_PORT': '19013', 'IM_NODE_ID': 'v3-native-1'}),
    ('mobile', 15173, [node, str(ROOT / 'frontend/mobile/node_modules/vite/bin/vite.js'), '--host', '0.0.0.0', '--port', '15173'], ROOT / 'frontend/mobile',
     {'PULSE_LOCAL_API_TARGET': 'http://127.0.0.1:18083', 'PULSE_LOCAL_IM_TARGET': 'ws://127.0.0.1:19013'}),
    ('admin', 15174, [node, str(ROOT / 'frontend/admin/node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '15174'], ROOT / 'frontend/admin',
     {'PULSE_LOCAL_API_TARGET': 'http://127.0.0.1:18083', 'VITE_API_BASE_URL': '/api', 'VITE_DEPLOY_PREFIX': ''}),
]
state = {}
for name, port, args, cwd, env in services:
    state[name] = {'port': port}
    if not listening(port):
        state[name]['pid'] = spawn(name, args, cwd, env)
    else:
        state[name]['alreadyRunning'] = True
    wait_for(lambda p=port: listening(p), name)
    if name == 'api':
        wait_for(lambda: urllib.request.urlopen('http://127.0.0.1:18083/actuator/health', timeout=2).status == 200, 'API migrations')

adb = ROOT / '.local/tools/platform-tools-37.0.3/platform-tools/adb'
if adb.exists():
    if not listening(5037):
        state['adb'] = {'pid': spawn('adb', [str(adb), '-L', 'tcp:localhost:5037', 'nodaemon', 'server'], ROOT, {})}
        wait_for(lambda: listening(5037), 'ADB')
    devices = run([str(adb), 'devices']).splitlines()[1:]
    for row in devices:
        fields = row.split()
        if len(fields) == 2 and fields[1] == 'device':
            subprocess.check_call([str(adb), '-s', fields[0], 'reverse', 'tcp:5173', 'tcp:15173'], stdout=subprocess.DEVNULL)
(LOCAL / 'v3-service-pids.json').write_text(json.dumps(state, indent=2))
print(json.dumps(state))
print('App server (USB): http://127.0.0.1:5173')
print('H5: http://127.0.0.1:15173/')
print('Admin: http://127.0.0.1:15174/admin/')
