"""
Modal deployment for Clocked backend + 2 live Nervos Fiber Testnet nodes (fnn v0.10.1).

Deploy:
    pip install modal
    modal setup          # skip if already logged in
    modal deploy modal_app.py

This produces a permanent endpoint like:
    https://<your-workspace>--clocked-api.modal.run

Then update your two Vercel Environment Variables on clocked-beige.vercel.app:
    BACKEND_URL        = https://<your-workspace>--clocked-api.modal.run
    NEXT_PUBLIC_WS_URL = wss://<your-workspace>--clocked-api.modal.run
and click Redeploy in Vercel.
"""

import os
import signal
import subprocess
import threading
import time
import urllib.request

import modal

FNN_VERSION = "v0.10.1"
PORT = 8080

# Set MODAL_MIN_CONTAINERS=1 before `modal deploy` if you want 24/7 warm (~$14/mo, covered by $30/mo free credits).
# Default 0 scales to zero after 15 min idle (<$1/mo) and wakes when Navbar hits /api/health.
MIN_CONTAINERS = int(os.environ.get("MODAL_MIN_CONTAINERS", "0"))

app = modal.App("clocked-backend")

volume = modal.Volume.from_name("clocked-data", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ca-certificates", "curl", "gnupg", "openssl", "jq")
    .run_commands(
        "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -",
        "apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*",
        f"mkdir -p /opt/fiber && "
        f"curl -fsSL https://github.com/nervosnetwork/fiber/releases/download/{FNN_VERSION}/fnn_{FNN_VERSION}-x86_64-linux-portable.tar.gz -o /tmp/fnn.tar.gz && "
        f"tar -xzf /tmp/fnn.tar.gz -C /opt/fiber && rm -f /tmp/fnn.tar.gz && "
        f"curl -fsSL https://raw.githubusercontent.com/nervosnetwork/fiber/{FNN_VERSION}/config/testnet/config.yml -o /opt/fiber/config.testnet.yml",
    )
    .add_local_dir(
        "apps/server",
        remote_path="/app",
        copy=True,
        ignore=["node_modules", "dist", "data"],
    )
    .run_commands(
        "cd /app && npm ci && npm run build && npm prune --omit=dev",
        "cp /app/entrypoint.sh /opt/fiber/entrypoint.sh && "
        "cp /app/bootstrap-channel.mjs /opt/fiber/bootstrap-channel.mjs && "
        "chmod +x /opt/fiber/entrypoint.sh",
    )
)


@app.cls(
    image=image,
    volumes={"/data": volume},
    cpu=0.25,
    memory=1024,
    min_containers=MIN_CONTAINERS,
    max_containers=1,
    scaledown_window=900,
    timeout=3600,
)
@modal.concurrent(max_inputs=100)
class ClockedBackend:
    @modal.enter()
    def start(self):
        env = os.environ.copy()
        env.update(
            {
                "PORT": str(PORT),
                "CLOCKED_DATA_DIR": "/data",
                "RUST_LOG": "info",
            }
        )

        self._stop_event = threading.Event()
        self.proc = subprocess.Popen(
            ["/opt/fiber/entrypoint.sh"],
            env=env,
            start_new_session=True,
        )

        # Wait until Clocked HTTP server is listening on PORT before accepting traffic
        deadline = time.time() + 60
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"entrypoint.sh exited early with code {self.proc.returncode}")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/health", timeout=2) as resp:
                    if resp.status == 200:
                        break
            except Exception:
                time.sleep(0.5)

        def _periodic_commit():
            while not self._stop_event.wait(25.0):
                try:
                    volume.commit()
                except Exception as exc:
                    print(f"[modal-volume] periodic commit warning: {exc}")

        self._commit_thread = threading.Thread(target=_periodic_commit, daemon=True)
        self._commit_thread.start()

    @modal.exit()
    def stop(self):
        self._stop_event.set()
        if getattr(self, "proc", None) and self.proc.poll() is None:
            try:
                pgid = os.getpgid(self.proc.pid)
                os.killpg(pgid, signal.SIGTERM)
                self.proc.wait(timeout=10)
            except Exception:
                try:
                    os.killpg(os.getpgid(self.proc.pid), signal.SIGKILL)
                except Exception:
                    pass
        try:
            volume.commit()
        except Exception as exc:
            print(f"[modal-volume] exit commit warning: {exc}")

    @modal.web_server(PORT, startup_timeout=90, label="clocked-api")
    def serve(self):
        # Server + both Fiber nodes are already running from @modal.enter()
        return
