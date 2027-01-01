// SPDX-License-Identifier: MIT OR Apache-2.0
// Generative collections: which piece (row of the table) each copy got, as Logos Pioneers tells it.
// Rows count from 0, so 0 is a piece; "not drawn yet" is null there and -1 here.
// Same rules as logic.mjs: Qt 6.9 runs it.

export var CORE = "logos_pioneers_core"
export var DRAWS = "draws"            // (config): every piece drawn so far
export var ROW = "draw_row"           // (config, number as text): the piece of one copy

/// What the app sends with "lez.nft.mint": such a claim carries no words.
export function request(config) { return { version: "1", config: config } }

/// A row of the table, or -1 for anything else.
export function rowOf(v, copies) {
    return typeof v === "number" && Math.floor(v) === v && v >= 0 && v < copies ? v : -1
}

/// From DRAWS: {minted, taken: [true where a copy has that piece], newest: [those pieces, last
/// minted first], sure, reading}, or null when
/// nothing is known. `sure`: a piece that isn't taken is free, or only just claimed.
export function drawsOf(answer, copies) {
    if (!answer || answer.ok !== true) return answer && answer.state === "reading" ? { reading: true } : null
    var reading = answer.state === "reading"
    if (answer.copies !== copies || typeof answer.minted !== "number" || !answer.rows) return reading ? { reading: true } : null
    var taken = [], newest = [], order = []
    for (var i = 0; i < copies; i++) taken.push(false)
    for (i = 0; i < answer.rows.length; i++) {
        var row = rowOf(answer.rows[i], copies)
        order.push(row)
        if (row < 0 || taken[row]) continue
        taken[row] = true
        newest.unshift(row)
    }
    return { minted: answer.minted, taken: taken, newest: newest, order: order, sure: answer.state === "complete" || answer.state === "drawing", reading: reading }
}

/// The testnet sometimes replaces a block it already showed, and then the claims in it are drawn
/// again. `claims`: [[number, row]] as told here before; `order`: the row of each number now.
/// {claims, was, now}: the claims as they stand, and the last piece that changed (-1: none did).
export function redrawn(claims, order) {
    var out = [], was = -1, now = -1
    for (var i = 0; i < claims.length; i++) {
        var n = claims[i][0], row = claims[i][1], found = n > 0 && n <= order.length ? order[n - 1] : -1
        if (found >= 0 && found !== row) { was = row; now = found; row = found }
        out.push([n, row])
    }
    return { claims: out, was: was, now: now }
}

/// `claims` with the remembered ones, each with the piece it has now. `kept`: [[number, holding]].
export function withKept(claims, kept, order) {
    var out = claims.slice()
    for (var i = 0; i < kept.length; i++) {
        var n = kept[i][0], known = false
        for (var j = 0; j < out.length; j++) if (out[j][0] === n) known = true
        if (!known && n > 0 && n <= order.length && order[n - 1] >= 0) out.push([n, order[n - 1]])
    }
    return out
}

/// From ROW: the piece, or -1 while it isn't drawn.
export function drawnRow(answer, copies) {
    return answer && answer.ok === true && answer.state === "drawn" ? rowOf(answer.row, copies) : -1
}
