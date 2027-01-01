#!/usr/bin/env python3
# SPDX-License-Identifier: MIT OR Apache-2.0
"""Draws the app's screens to PNG files without Basecamp, with a stand-in for its bridge.

  screens.py <qml binary> <folder with metadata.json and qml/> <output folder>

Needs QML_IMPORT_PATH and QT_PLUGIN_PATH for a Qt 6 install with Logos.Theme, and
QT_QPA_PLATFORM=offscreen. SCENES="open item" draws only those.
"""
import json, os, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

MOCK = '''import QtQuick
QtObject {
    property string answer: "landed"
    property int minted: 3
    property bool unclaimed: false   // the next Download finds the claim's block replaced
    property var rows: [2, 0, 5]     // a generative collection's pieces
    function callModuleAsync(m, f, args, cb) {
        if (f === "draws") return Qt.callLater(function () {
            var all = minted >= COPIES, got = all ? Array.from({ length: COPIES }, function (_, i) { return i }) : rows
            cb(JSON.stringify({ ok: true, copies: COPIES, minted: Math.max(minted, got.length), drawn: got.length, rows: got, state: "drawing" }))
        })
        if (f === "piece_save" && unclaimed) { unclaimed = false; rows = [2, 4]; return Qt.callLater(function () { cb(JSON.stringify({ ok: false, state: "unclaimed", error: "Nobody has claimed this piece yet." })) }) }
        if (f === "piece_save") return Qt.callLater(function () { cb(JSON.stringify({ ok: true, file: "skulls-2.png", path: "/x" })) })
        if (f.indexOf("piece") === 0 || f === "share_x") return Qt.callLater(function () { cb(null) })
        if (f === "draw_row") return Qt.callLater(function () { cb(JSON.stringify({ ok: true, number: Number(args[1]), row: 1, state: "drawn" })) })
        if (args[1].indexOf("DCRRy1") > 0) return Qt.callLater(function () {
            var sent = args[1].indexOf("sent") > 0
            cb(JSON.stringify({ ok: true, result: { data: { actor_states: sent ? {} : { "DCRRy1brERFcJyHeUXHi84MLrwBB2gxM53kuT9Wxmw6w": Array(33).fill(2).concat([1]) } } } }))
        })
        var b = MINT; b[AT] = minted; b[AT + 1] = 0
        if (minted >= 0) Qt.callLater(function () { cb(JSON.stringify({ ok: true, result: { data: { actor_states: { "A87cJcWrp5w4t5ttMogoz6b43TKdTnFGgcBfnAeUAjj2": b } } } })) })
    }
    function request(name, args, cb) {
        if (answer === "missing") return cb({ ok: false, error: "unavailable" })
        if (answer === "wait") return
        if (answer === "landed") { minted++; rows = [2, 1]; cb({ ok: true, data: { state: "landed", number: minted, row: 1 } }) }
        else if (answer === "undrawn") { minted++; rows = [2, 1]; cb({ ok: true, data: { state: "landed", number: minted, row: null } }) }
        else cb({ ok: false, data: { state: answer, message: answer === "no" ? "The account you pay with has too little test LEZ." : "" } })
    }
}
'''
SCENES = {
    "open": ("landed", ""), "item": ("landed", "root.open = 1"), "minted": ("landed", "root.mint()"),
    "minted-grid": ("landed", "root.mint(); root.open = -1"), "missing": ("missing", "root.mint()"),
    "saved": ("landed", "root.mint(); root.share('save')"), "old-core": ("landed", "root.mint(); root.share('x')"),
    "redrawn": ("landed", "root.mint(); root.bridge.unclaimed = true; root.share('save')"),
    "x-redrawn": ("landed", "root.mint(); root.bridge.rows = [2, 4]; root.share('x')"), "x-unclaimed": ("landed", "root.open = 9; root.share('x')"),
    "waiting": ("wait", "root.mint()"), "refused": ("no", "root.mint()"), "soldout": ("sold", ""),
    # claimed here before: 1 and 3 are still held, 2 was sent away
    "kept": ("kept", ""), "kept-yours": ("kept", "root.onlyOwned = true"), "kept-item": ("kept", "root.open = root.owned[0]"), "kept-sent": ("kept", "root.open = root.shown[1]"),
    "many": ("many", ""), "many-down": ("many", "find(root, 'grid').positionViewAtIndex(150, 0)"),
}
DRAWN = {"drawing": ("undrawn", "root.mint()"), "drawn-late": ("undrawn", "root.mint(); root.readRow(root.drawing[0])")}
SIZES = {1180: 800, 700: 800, 390: 780}
MARK = "Item {\n    id: root\n"


def main():
    qml, app, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
    record = list(bytes.fromhex(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "zombies-config.hex")).read().strip()))
    at = 129 + 16 + 32
    for _ in range(2):
        at += 4 + int.from_bytes(bytes(record[at:at + 4]), "little")
    text = open(os.path.join(app, "qml", "data.mjs")).read()
    copies = json.loads(text.split("COLLECTION = ")[1].split("\nexport")[0])["copies"]
    if '"type": "generative"' in text:
        SCENES.update(DRAWN)
    record[at:at + 16] = list((copies + 1).to_bytes(16, "little"))
    def draw(job):
        name, width, theme = job
        (answer, do), height = SCENES[name], SIZES[width]
        with tempfile.TemporaryDirectory() as tmp:
            dir = os.path.join(tmp, "qml")
            shutil.copytree(os.path.join(app, "qml"), dir)
            for f in os.listdir(dir):
                if f.endswith(".qml"):
                    p = os.path.join(dir, f)
                    s = open(p).read().replace("(Theme.typography.scale || 1)", "1")
                    if theme == "light" and f == "CollectionLook.qml":
                        found = [q for q in (os.path.join(d, "Logos/Theme/builtin/logos.light/theme.json") for d in os.environ.get("QML_IMPORT_PATH", "").split(":")) if os.path.exists(q)]
                        pal = {k: "#" + v[7:] + v[1:7] if len(v) == 9 else v for k, v in json.load(open(found[0]))["palette"].items()}
                        s = s.replace("Theme.palette", "light").replace("Theme.isDark", "false").replace("QtObject {\n", "QtObject {\n    readonly property var light: (%s)\n" % json.dumps(pal), 1)
                    elif f == "CollectionLook.qml":
                        s = s.replace("Theme.palette", "Theme.darkTheme").replace("Theme.isDark", "true")
                    open(p, "w").write(s)
            open(os.path.join(dir, "Mock.qml"), "w").write(MOCK.replace("MINT", json.dumps(record)).replace("COPIES", str(copies)).replace("AT + 1", str(at + 17)).replace("[AT]", "[%d]" % (at + 16)))
            # The stand-in for what the app remembers: the real one would write on this computer.
            open(os.path.join(dir, "CollectionMemory.qml"), "w").write("import QtQuick\nItem { function load(c) { return %s } function keep(c, n, h) { } }" % ('[[1, "a"], [2, "sent"], [3, "c"]]' if answer == "kept" else "[]"))
            rows = {"kept": "[2, 0, 5]", "many": "Array.from({ length: Math.min(200, COPIES) }, function (_, i) { return i * 7 % COPIES })"}.get(answer)
            if rows:
                p = os.path.join(dir, "Mock.qml")
                s = open(p).read()
                open(p, "w").write(s.replace("property var rows: [2, 0, 5]", "property var rows: " + rows.replace("COPIES", str(copies))))
            p = os.path.join(dir, "Main.qml")
            s = open(p).read()
            assert MARK in s
            s = s.replace(MARK, MARK + '    Mock { id: logos; answer: "%s"; minted: %d }\n' % ("landed" if answer in ("sold", "kept", "many") else answer, {"sold": copies, "kept": 3, "many": min(200, copies)}.get(answer, 1)), 1)
            open(p, "w").write(s)
            png = os.path.join(out, "%s-%d-%s.png" % (name, width, theme))
            shot = os.path.join(dir, "Shot.qml")
            open(shot, "w").write('''import QtQuick
import QtQuick.Window
Window { width: %d; height: %d; visible: true
  Main { id: root; anchors.fill: parent }
  function find(o, name) { for (var i = 0; i < o.children.length; i++) { var c = o.children[i], f = c.objectName === name ? c : find(c, name); if (f) return f } return null }
  Timer { interval: 400; running: true; onTriggered: { %s } }
  Timer { interval: 1300; running: true; onTriggered: root.grabToImage(function (r) { r.saveToFile("%s"); Qt.exit(0) }) } }
''' % (width, height, do, png))
            r = subprocess.run([qml, shot], capture_output=True, text=True, timeout=60)
            noise = [l for l in r.stderr.splitlines() if l and not any(n in l for n in ("OpenGLContext", "qt.qpa.fonts", "font family aliases"))]
            if noise or not os.path.exists(png):
                return "\n  ".join(["%s %d %s" % (name, width, theme)] + noise[:4])

    with ThreadPoolExecutor(3) as pool:
        failed = [r for r in pool.map(draw, [(n, w, t) for n in (os.environ.get("SCENES", "").split() or SCENES) for w in SIZES for t in ("dark", "light")]) if r]
    print(*failed[:12], sep="\n")
    sys.exit(1 if failed else 0)


main()
