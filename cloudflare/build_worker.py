"""Bundle the existing frontend into one module for the Cloudflare dashboard."""
import base64
import json
from pathlib import Path

cloudflare = Path(__file__).resolve().parent
web = cloudflare.parent / "web"
files = {
    "/": ("index.html", "text/html"),
    "/app.js": ("app.js", "text/javascript"),
    "/style.css": ("style.css", "text/css"),
    "/config.js": ("config.js", "text/javascript"),
    "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
}
assets = {
    route: (mime + "; charset=utf-8", (web / filename).read_text(encoding="utf-8"))
    for route, (filename, mime) in files.items()
}
for filename in ("icon-192.png", "icon-512.png", "apple-touch-icon.png", "airbnb.png", "booking.png",
                 "expense-iren.png", "expense-nwg.png", "expense-iliad.png", "expense-alba.png"):
    assets["/" + filename] = (
        "image/png", base64.b64encode((web / filename).read_bytes()).decode("ascii")
    )
source = (cloudflare / "worker.js").read_text(encoding="utf-8")
marker = "/* BUILD_ASSETS */ null"
assert source.count(marker) == 1
(cloudflare / "worker.deploy.js").write_text(
    source.replace(marker, json.dumps(assets, indent=2), 1), encoding="utf-8"
)
