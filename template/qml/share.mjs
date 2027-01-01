// SPDX-License-Identifier: MIT OR Apache-2.0
// Download and share a claimed piece. Logos Pioneers makes the file and opens the browser; the
// person presses Post themselves, on X and in Somewhere. Same rules as logic.mjs: Qt 6.9 runs it.
import { answerOf, formatNumber } from "./logic.mjs"

export var PNG = "piece_png"          // (config, row as text): {ok, name, bytes, png as base64}
export var SAVE = "piece_save"        // (config, row as text): {ok, file, path}
export var X = "share_x"              // (text): {ok}
export var SOMEWHERE = "somewhere.compose"
// Basecamp refuses longer strings between apps, and Somewhere takes no larger picture.
export var PART = 60000, MOST = 307200

var UPDATE = "This needs Logos Pioneers 0.12.1 or newer. Update it in Basecamp’s Applications."

/// What the post says. `row` counts from 0; "I got" only for a piece claimed here.
export function words(name, row, collection, yours) {
    var at = row + 1, of = formatNumber(collection.copies), what = String(name)
    what += new RegExp("#" + at + "$").test(what) ? " of " + of : ", " + formatNumber(at) + " of " + of
    return ((yours ? "I got " : "") + what + ", on Logos.").slice(0, 250) + (collection.link ? " " + collection.link : "")
}

/// The core's answer: {ok, text}. An older core has no such method, and then nothing comes back.
export function said(reply, good) {
    var a = answerOf(reply)
    if (a && a.ok === true) return { ok: true, text: good(a) }
    var error = a && typeof a.state === "string" && typeof a.error === "string" ? a.error.slice(0, 300).trim() : ""
    return { ok: false, text: error !== "" ? error : UPDATE }
}
export function saved(a) { return "In your Downloads folder: " + String(a.file || "").slice(0, 120) }
export function opened() { return "X opened in your browser. Nothing is posted until you post it there." }

/// The PNG's base64 in parts, or null when it isn't there or is too large.
export function parts(png) {
    if (typeof png !== "string" || png === "" || png.length > Math.ceil(MOST / 3) * 4) return null
    var out = []
    for (var i = 0; i < png.length; i += PART) out.push(png.slice(i, i + PART))
    return out
}

/// What Basecamp says after Somewhere was asked. ok: it opened there, not that it was posted.
export function somewhere(a, b, c) {
    var r = a && typeof a === "object" ? a : { ok: a === true, error: c }
    if (r.ok === true) return { ok: true, text: "Somewhere is open. If you had already started a post there, finish it and share again." }
    var error = String(r.error || "")
    if (/cancel|declin|dismiss/i.test(error)) return { ok: false, text: "Cancelled. Nothing was shared." }
    if (/time/i.test(error)) return { ok: false, text: "Somewhere didn’t answer. Look there before you try again." }
    if (/unavailable|no handler|no provider|not installed|not found/i.test(error)) return { ok: false, text: "This needs the newest Somewhere app. Install or update it in Basecamp’s Applications." }
    return { ok: false, text: "Somewhere couldn’t take it. Nothing was shared." }
}
