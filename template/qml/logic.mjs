// SPDX-License-Identifier: MIT OR Apache-2.0
// Plain helpers, used by the app in Basecamp and by launch.mjs in Node. Basecamp's Qt 6.9 runs
// this: no BigInt, no optional chaining, no arrow functions, no spread, no generators, no sort.

export var MINT_PROGRAM = "A87cJcWrp5w4t5ttMogoz6b43TKdTnFGgcBfnAeUAjj2"
export var NFT_PROGRAM = "DCRRy1brERFcJyHeUXHi84MLrwBB2gxM53kuT9Wxmw6w"    // keeps who holds which copy
export var MINT_INTENT = "lez.nft.mint"
export var PIONEERS_LIST = "https://logos-names.wrapit.workers.dev/basecamp/logos-repo.json"

/// The bytes `program` keeps in an account, from getAccountView's or getAccount's answer. null: none.
export function viewBytes(result, program) {
    var r = result && typeof result === "object" ? result : null
    if (!r) return null
    var data = r.data && typeof r.data === "object" ? r.data : r
    var states = data.actor_states && typeof data.actor_states === "object" ? data.actor_states : null
    var b = states ? states[program] : null
    return b && typeof b.length === "number" ? b : null
}

function utf8(bytes) {
    var hex = ""
    for (var i = 0; i < bytes.length; i++) hex += "%" + ("0" + bytes[i].toString(16)).slice(-2)
    try { return decodeURIComponent(hex) } catch (e) { return "" }
}

/// A collection's own record (mint v3 to v6): {name, uri, copies, minted, free, open}, or null.
export function decodeMint(b) {
    var at = 129    // after version, salt, staging, definition, master
    function number(size) {
        var n = 0
        for (var i = size - 1; i >= 0; i--) n = n * 256 + b[at + i]
        at += size
        return n
    }
    function text() {
        if (at + 4 > b.length) return null
        var size = number(4)
        if (size > 1024 || at + size > b.length) return null
        var out = utf8(Array.prototype.slice.call(b, at, at + size))
        at += size
        return out
    }
    if (!b || b.length < 200 || (b[0] !== 3 && b[0] !== 6)) return null
    var price = number(16)
    at += 32
    var name = text(), uri = name === null ? null : text()
    if (uri === null || at + 25 > b.length) return null
    var supply = number(16), minted = number(8), anyone = b[at] === 0    // v3 to v5: no minter
    if (b[0] === 6) {
        // v6: the description, a list of who may claim, and a limit for each wallet.
        if (text() === null || at + 5 > b.length) return null
        anyone = number(1) === 0 && number(4) === 0
    }
    return { name: name, uri: uri, copies: supply - 1, minted: minted, free: price === 0, open: anyone }
}

/// What a module of Basecamp answered: an object, or null.
export function answerOf(reply) {
    var v = reply
    for (var i = 0; i < 3 && typeof v === "string"; i++) {
        try { v = JSON.parse(v) } catch (e) { return null }
    }
    if (v && typeof v === "object" && v.success === true && v.value !== undefined) return answerOf(v.value)
    return v && typeof v === "object" ? v : null
}

/// The text a claim needs. The mint program gives one copy for each different set of words and
/// ignores digits, so each claim gets made-up words of its own. `random` gives 0 to 1.
export function claimText(name, random) {
    var a = "bdfgklmnprstvz", e = "aeiou", code = ""
    for (var i = 0; i < 8; i++) {
        if (i === 4) code += " "
        code += a.charAt(Math.floor(random() * a.length)) + e.charAt(Math.floor(random() * e.length))
    }
    var plain = String(name).replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim().slice(0, 64)
    return (plain === "" ? "" : plain + ", ") + "claim " + code
}

export function formatNumber(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

/// How the request to Logos Pioneers ended: {state: landed|working|cancelled|taken|missing|no, message, number}.
/// A copy whose row is drawn (mint v6) also has `row`, once Logos Pioneers knows it.
export function mintAnswer(a, b, c) {
    var res = a && typeof a === "object" ? a : { ok: a === true, data: b, error: c }
    var data = answerOf(res.data) || {}
    var said = typeof data.message === "string" ? data.message.slice(0, 300).trim() : ""
    var error = String(res.error || ""), state = String(data.state || "")
    var n = Number(data.number) || 0
    if (state === "landed") {
        var won = { state: "landed", number: n, message: n > 0 ? "It’s yours: number " + formatNumber(n) + "." : "It’s yours." }
        if (typeof data.row === "number") won.row = data.row
        if (typeof data.holding === "string") won.holding = data.holding
        return won
    }
    if (state === "working") return { state: "working", number: 0, message: said !== "" ? said : "Sent, not confirmed yet. It shows in Logos Pioneers, under Collections, once it is in a block." }
    if (state === "taken") return { state: "taken", number: 0, message: "That claim didn’t go through and nothing was paid. Press Mint again." }
    if (/^(cancelled|canceled|declined)$/.test(state) || /cancel|declin|reject|denied|dismiss|abort/i.test(error))
        return { state: "cancelled", number: 0, message: "Cancelled. Nothing was sent." }
    if (said !== "") return { state: "no", number: 0, message: said }
    if (/unavailable|no handler|no provider|not installed|not found/i.test(error)) return { state: "missing", number: 0, message: "" }
    if (/time/i.test(error)) return { state: "working", number: 0, message: "Logos Pioneers didn’t answer in time. Look in its Collections before you mint again." }
    // Logos Pioneers 0.12.0 can lose its answer on the way, also after a claim was sent.
    return { state: "unclear", number: 0, message: "No clear answer from Logos Pioneers. Look in its Collections before you mint again." }
}

/// The copies of a generative collection: {name, pictures, traits}, pictures from the bottom up.
/// A part has one picture for each value, and more where it looks different beside another value.
export function pieces(parts) {
    var out = []
    for (var n = 0; n < parts.rows.length; n++) {
        var row = parts.rows[n], traits = [], pictures = []
        for (var i = 0; i < row.length; i++)
            if (row[i] >= 0) traits.push([parts.layers[i].name, parts.layers[i].values[row[i]]])
        for (i = 0; i < row.length; i++) {
            var plain = null, special = null, all = parts.layers[i].pictures
            for (var j = 0; row[i] >= 0 && j < all.length; j++) {
                if (all[j][0] !== row[i]) continue
                if (all[j][1] === "") plain = all[j][2]
                for (var k = 0; special === null && k < traits.length; k++)
                    if (traits[k][0] !== parts.layers[i].name && traits[k][1] === all[j][1]) special = all[j][2]
            }
            if (special !== null) pictures.push(special)
            else if (plain !== null) pictures.push(plain)
        }
        out.push({ name: (parts.names && parts.names[n]) || parts.collection + " #" + (n + 1), pictures: pictures, width: parts.width, height: parts.height, traits: traits })
    }
    return out
}

/// For each trait of an item: {name, value, share}, with how many items have the same.
export function traitRows(item, items) {
    var rows = []
    for (var i = 0; i < item.traits.length; i++) {
        var t = item.traits[i], same = 0
        for (var j = 0; j < items.length; j++)
            for (var k = 0; k < items[j].traits.length; k++)
                if (items[j].traits[k][0] === t[0] && items[j].traits[k][1] === t[1]) same++
        rows.push({ name: t[0], value: t[1], share: items.length > 1 ? formatNumber(same) + " of " + formatNumber(items.length) : "" })
    }
    return rows
}

/// The pieces the app shows, last minted first: only what is claimed. `mine` are pieces claimed here
/// that the last reading may not have yet. A series goes out in order, so there the count says it all.
export function shownPieces(newest, minted, drawn, mine, copies) {
    var out = [], seen = {}
    function add(row) { if (row >= 0 && row < copies && !seen[row]) { seen[row] = true; out.push(row) } }
    for (var i = mine.length - 1; i >= 0; i--) if (!drawn || newest.indexOf(mine[i]) < 0) add(mine[i])
    if (drawn) for (i = 0; i < newest.length; i++) add(newest[i])
    else for (i = Math.min(minted, copies) - 1; i >= 0; i--) add(i)
    return out
}

/// Whether an account still holds its copy, from its state under the NFT program; null: not known.
export function stillHeld(answer) {
    if (!answer || answer.ok !== true || !answer.result || !answer.result.data) return null
    var b = viewBytes(answer.result, NFT_PROGRAM)
    return b !== null && b.length === 34 && b[33] === 1
}

/// The side of a square for `item` in `room`: each pixel of small art the same whole number of
/// the screen's pixels, so it stays sharp.
export function thumbSize(room, item, density) {
    var side = item ? Math.max(item.width, item.height) : 0
    if (side < 1 || side > 128) return Math.floor(room)
    return Math.round(Math.max(1, Math.floor(room * density / side)) / density * side)
}
