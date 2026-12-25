"""Empaquette les réseaux de WebSR pour upscale.js.

Usage : python tools/pack-models.py <dossier websr> <fichier de sortie> NOM=chemin.bin [NOM=chemin.json ...]
"""
import base64
import json
import struct
import sys
from pathlib import Path


def read(path: Path) -> dict:
    if path.suffix == ".json":
        layers = json.loads(path.read_text())["layers"]
        return {n: (l["weights"], l["bias"]) for n, l in layers.items() if l.get("weights")}
    data = path.read_bytes()
    assert data[:4] == b"A4K\0"
    at, layers = 12, {}
    for _ in range(struct.unpack_from("<I", data, 8)[0]):
        length = struct.unpack_from("<I", data, at)[0]
        name = data[at + 4 : at + 4 + length].decode()
        at += 4 + length
        weights, bias = struct.unpack_from("<2I", data, at)
        values = struct.unpack_from(f"<{weights + bias}f", data, at + 8)
        at += 8 + 4 * (weights + bias)
        layers[name] = (values[:weights], values[weights:])
    return layers


def pack(layers: dict) -> str:
    groups = sum(n.startswith("conv2d_tf") for n in layers)
    depth = (len(layers) - 3) // groups
    names = [
        f"conv2d_{f'{i}_' if i else ''}tf{g or ''}" for i in range(depth) for g in range(groups)
    ] + [f"conv2d_last_tf{c or ''}" for c in range(3)]
    out = struct.pack("<2B", groups, depth)
    for name in names:
        for values in layers[name]:
            out += struct.pack(f"<{len(values)}e", *values)
    return base64.b64encode(out).decode()


root, output, *models = sys.argv[1:]
lines = ["// Produit par tools/pack-models.py. Réseaux WebSR, licence MIT : voir THIRD-PARTY.md."]
for model in models:
    name, path = model.split("=")
    lines.append(f"const {name} = '{pack(read(Path(root) / path))}';")
Path(output).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
