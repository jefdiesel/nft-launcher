// An NFT collection. Made with nft-launcher: the words, pictures and traits are in data.mjs.
// Logos Pioneers does the minting: this app asks it, holds no keys and sends nothing itself.
import QtQuick
import QtQuick.Window
import "logic.mjs" as Logic
import "draws.mjs" as Draws
import "share.mjs" as Share
import "data.mjs" as Data

Item {
    id: root
    objectName: "nftCollection"
    readonly property var collection: Data.COLLECTION
    readonly property var items: Data.PARTS ? Logic.pieces(Data.PARTS) : Data.ITEMS
    readonly property bool series: collection.type !== "editions"
    property int minted: -1             // -1: not known
    property bool asking: false
    property string note: ""
    property string noteKind: ""        // good, bad or ""
    property bool pioneersMissing: false
    property var mine: []               // numbers claimed since the app opened
    property int open: -1               // the item shown large
    // A generative collection: which piece a copy is gets drawn after its mint is in a block.
    readonly property bool drawn: collection.type === "generative"
    property bool sure: false           // `taken` is whole, as far as the chain is read
    property bool reading: false        // Logos Pioneers is still reading the chain
    property var taken: []              // for each piece, whether a copy has it
    property var newest: []             // those pieces, last minted first
    property var claims: []             // [number, piece] of each one minted here
    property var order: []              // the piece of each claim, in the order they were claimed
    property var kept: []               // [number, holding] of each one claimed here, also before today
    property var gone: []               // those numbers whose holding is empty now: sent to somebody else
    readonly property var ownNumbers: mine.concat(kept.map(function (k) { return k[0] })).filter(function (n) { return root.gone.indexOf(n) < 0 })
    readonly property var mineRows: claims.filter(function (c) { return root.gone.indexOf(c[0]) < 0 }).map(function (c) { return c[1] })
    property int watch: 0               // looks left at the usual moment for a claim's block to be replaced
    property string again: ""           // said when a piece was drawn again
    // What the grid shows: the claimed ones only.
    readonly property var shown: series ? Logic.shownPieces(newest, minted, drawn, drawn ? mineRows : mine.map(function (n) { return n - 1 }), items.length) : []
    readonly property var owned: shown.filter(function (row) { return root.yoursAt(row) })
    property bool onlyOwned: false
    readonly property var listed: onlyOwned && owned.length > 0 ? owned : shown
    property var drawing: []            // copies minted here whose piece isn't known yet
    property int looks: 0               // how often that was looked up
    property int got: -1                // the piece just minted, while it is shown
    property string doing: ""           // save, x or somewhere, while that runs
    property string shareNote: ""
    property bool shareGood: false
    onOpenChanged: { if (open !== got) { got = -1; again = "" } shareNote = "" }
    readonly property bool soldOut: minted >= 0 && minted >= collection.copies
    readonly property int edge: width < 620 ? 18 : 40
    readonly property var bridge: typeof logos !== "undefined" ? logos : null

    CollectionLook { id: skin }
    Rectangle { anchors.fill: parent; color: skin.slate }

    function readCount() {
        if (!bridge || !bridge.callModuleAsync) return
        if (drawn) return readDraws()
        var params = JSON.stringify([{ account_id: collection.config, program_account_id: Logic.MINT_PROGRAM }])
        try {
            bridge.callModuleAsync("logos_pioneers_core", "read", ["getAccountView", params], function (reply) {
                var a = Logic.answerOf(reply)
                var bytes = a && a.ok === true ? Logic.viewBytes(a.result, Logic.MINT_PROGRAM) : null
                var found = bytes ? Logic.decodeMint(bytes) : null
                // The count read can be a block behind a copy that was just claimed here.
                if (found) root.minted = Math.max(found.minted, Math.max.apply(null, [0].concat(root.mine)))
            })
        } catch (e) { }
    }
    /// A claim made here is remembered, so it still shows as yours the next time.
    function remember(number, holding) {
        if (number <= 0) return
        kept = kept.filter(function (k) { return k[0] !== number }).concat([[number, holding]])
        if (memory.item) memory.item.keep(collection.config, number, holding)
    }
    /// Asks the chain whether the remembered ones are still held. No answer changes nothing.
    function checkKept() {
        if (!bridge || !bridge.callModuleAsync) return
        kept.forEach(function (k) {
            if (k[1] === "") return
            try {
                bridge.callModuleAsync("logos_pioneers_core", "read", ["getAccountView", JSON.stringify([{ account_id: k[1], program_account_id: Logic.NFT_PROGRAM }])], function (reply) {
                    var held = Logic.stillHeld(Logic.answerOf(reply))
                    if (held === null || held === (root.gone.indexOf(k[0]) < 0)) return
                    root.gone = held ? root.gone.filter(function (n) { return n !== k[0] }) : root.gone.concat([k[0]])
                })
            } catch (e) { }
        })
    }
    /// How many are claimed and which pieces they are.
    function readDraws() {
        try {
            bridge.callModuleAsync(Draws.CORE, Draws.DRAWS, [collection.config], function (reply) {
                var found = Draws.drawsOf(Logic.answerOf(reply), root.items.length)
                root.reading = found !== null && found.reading
                if (!found || !found.taken) return
                root.taken = found.taken
                root.newest = found.newest
                root.sure = found.sure
                root.order = found.order
                root.claims = Draws.withKept(root.claims, root.kept, found.order)
                root.follow(Draws.redrawn(root.claims, found.order))
                root.minted = Math.max(found.minted, Math.max.apply(null, [0].concat(root.mine)))
            })
        } catch (e) { }
    }
    /// The block of a claim was replaced and the piece drawn again: show the one it is now.
    function follow(found) {
        if (found.now < 0) return
        claims = found.claims
        var words = "The testnet replaced the block with your claim, so yours was drawn again. You got " + items[found.now].name + "."
        say(words, "good")
        if (open !== found.was) return
        got = found.now
        open = found.now
        again = words
    }
    /// Asks for the piece of a copy minted here.
    function readRow(number) {
        try {
            bridge.callModuleAsync(Draws.CORE, Draws.ROW, [collection.config, String(number)], function (reply) {
                var row = Draws.drawnRow(Logic.answerOf(reply), root.items.length)
                if (row < 0 || root.drawing.indexOf(number) < 0) return
                root.drawing = root.drawing.filter(function (n) { return n !== number })
                root.reveal(number, row)
                root.readCount()
            })
        } catch (e) { }
    }
    function reveal(number, row) {
        claims = claims.filter(function (c) { return c[0] !== number }).concat([[number, row]])
        watch = 40
        got = row
        open = row
        say("You got " + items[row].name + ".", "good")
    }
    /// A copy of a generative collection is on chain: show it, or wait for its piece.
    function landed(number, row) {
        if (number > 0) mine = mine.concat([number])
        if (minted >= 0 && minted < number) minted = number
        if (row >= 0) return reveal(number, row)
        if (number <= 0) return say("Your mint is on chain. See which one you got in Logos Pioneers, under Collections.", "good")
        looks = 0
        drawing = drawing.concat([number])
        open = -1
        say("Your mint is on chain. Making sure it stays there before yours is shown: usually about 3 minutes… If you close this, it shows in Logos Pioneers.", "")
    }
    function mint() {
        if (asking || soldOut) return
        if (!bridge || !bridge.request) { pioneersMissing = true; return }
        asking = true
        pioneersMissing = false
        say("Finish it in Logos Pioneers." + (drawn ? "" : " The made-up words you see there only tell your claim apart from others."), "")
        var done = false
        function answered(a, b, c) {
            if (done) return
            done = true
            root.asking = false
            var got = Logic.mintAnswer(a, b, c)
            root.pioneersMissing = got.state === "missing"
            if (got.state === "landed") root.remember(got.number, got.holding || "")
            if (root.drawn && got.state === "landed") {
                root.landed(got.number, Draws.rowOf(got.row, root.items.length))
                return root.readCount()
            }
            root.say(got.message, got.state === "landed" ? "good" : got.state === "no" || got.state === "taken" ? "bad" : "")
            if (got.state === "landed" && got.number > 0) {
                root.mine = root.mine.concat([got.number])
                if (root.minted >= 0 && root.minted < got.number) root.minted = got.number
                if (root.series && got.number <= root.items.length) root.open = got.number - 1
            }
            root.readCount()
        }
        try {
            bridge.request(Logic.MINT_INTENT, drawn ? Draws.request(collection.config)
                : { version: "1", config: collection.config, prompt: Logic.claimText(collection.name, Math.random) }, answered)
        } catch (e) { answered(false, null, "unavailable") }
    }
    function say(text, kind) { note = text; noteKind = kind }
    function yoursAt(row) { return drawn ? mineRows.indexOf(row) >= 0 : ownNumbers.indexOf(row + 1) >= 0 }
    /// Download, Share on X or Share on Somewhere for the piece shown.
    function share(how) {
        if (doing !== "" || open < 0) return
        var row = open, text = Share.words(items[row].name, row, collection, yoursAt(row))
        doing = how
        shareNote = ""
        function told(r) { root.doing = ""; if (root.open === row) { root.shareGood = r.ok; root.shareNote = r.text } }
        function refused(reply) {
            var a = Logic.answerOf(reply)
            if (!a || a.state !== "unclaimed" || !root.yoursAt(row)) return false
            told({ ok: false, text: "The testnet changed something about your claim. Checking which one is yours…" })
            root.readCount()
            return true
        }
        if (!bridge || !bridge.callModuleAsync) return told(Share.said(null))
        try {
            if (how === "save") bridge.callModuleAsync(Draws.CORE, Share.SAVE, [collection.config, String(row)], function (reply) { if (!refused(reply)) told(Share.said(reply, Share.saved)) }, 60000)
            else if (how === "x") {
                // A text says nothing about the chain, so the piece is looked up first.
                var post = function () {
                    try { root.bridge.callModuleAsync(Draws.CORE, Share.X, [text], function (reply) { told(Share.said(reply, Share.opened)) }, 60000) }
                    catch (e) { told(Share.said(null)) }
                }
                if (!drawn) return post()
                bridge.callModuleAsync(Draws.CORE, Draws.DRAWS, [collection.config], function (reply) {
                    var found = Draws.drawsOf(Logic.answerOf(reply), root.items.length)
                    if (found && found.order && found.order.indexOf(row) >= 0) return post()
                    told({ ok: false, text: found && found.order && found.sure ? "This piece isn’t claimed on chain. Nothing was shared." : "The chain can’t be read just now. Nothing was shared. Try again in a minute." })
                    if (found && found.order) root.follow(Draws.redrawn(root.claims, found.order))
                }, 60000)
            }
            else bridge.callModuleAsync(Draws.CORE, Share.PNG, [collection.config, String(row)], function (reply) {
                var a = Logic.answerOf(reply), png = a && a.ok === true ? Share.parts(a.png) : null
                if (refused(reply)) return
                if (!png) return told(Share.said(a && a.ok === true ? { ok: false, state: "large", error: "This picture is too large for Somewhere. Download it and add it there." } : reply))
                try { root.bridge.request(Share.SOMEWHERE, { version: "1", text: text, picture: png }, function (x, y, z) { told(Share.somewhere(x, y, z)) }) }
                catch (e) { told(Share.somewhere(false, null, "unavailable")) }
            }, 60000)
        } catch (e) { told(Share.said(null)) }
    }
    readonly property int at: listed.indexOf(open)      // where the open one is in the grid
    function step(by) {
        if (open >= 0 && at >= 0 && at + by >= 0 && at + by < listed.length) open = listed[at + by]
    }

    Loader { id: memory; source: "CollectionMemory.qml" }
    Component.onCompleted: {
        if (memory.item) kept = memory.item.load(collection.config)
        readCount()
        checkKept()
    }
    Timer { interval: 60000; running: root.visible && root.kept.length > 0; repeat: true; onTriggered: root.checkKept() }
    Timer {
        interval: root.reading ? 5000 : root.watch > 0 ? 15000 : 60000
        running: root.visible; repeat: true
        onTriggered: { if (root.watch > 0) root.watch--; root.readCount() }
    }
    Timer {
        interval: root.looks < 180 ? 5000 : 60000
        running: root.drawing.length > 0; repeat: true
        onTriggered: {
            root.looks++
            if (root.looks === 72) root.say("Your mint is on chain. The testnet is slow, so yours isn’t shown yet. It shows here, and in Logos Pioneers under Collections, as soon as it can.", "")
            for (var i = 0; i < root.drawing.length; i++) root.readRow(root.drawing[i])
        }
    }

    // The words, the button and the count: over the grid, or beside the one picture.
    component Head: Column {
        spacing: 14
        Text { width: parent.width; textFormat: Text.PlainText; text: root.collection.name; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(30); font.weight: Font.DemiBold; wrapMode: Text.Wrap }
        Text { width: parent.width; textFormat: Text.PlainText; text: "By " + root.collection.by; color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(16); wrapMode: Text.Wrap }
        Text { visible: root.collection.description !== ""; width: Math.min(parent.width, skin.px(680)); textFormat: Text.PlainText; text: root.collection.description; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(17); lineHeight: 1.25; wrapMode: Text.Wrap }
        Flow {
            width: parent.width
            spacing: 16
            CollectionButton {
                objectName: "mintButton"
                look: skin
                strong: true
                live: !root.asking && !root.soldOut
                label: root.soldOut ? "All claimed" : root.asking ? "Waiting for Logos Pioneers…" : root.ownNumbers.length > 0 ? "Mint another" : "Mint for free"
                onChosen: root.mint()
            }
            Text {
                visible: !root.series
                height: skin.px(42); verticalAlignment: Text.AlignVCenter
                textFormat: Text.PlainText
                text: root.minted < 0 ? Logic.formatNumber(root.collection.copies) + (root.collection.copies === 1 ? " copy" : " copies")
                                      : Logic.formatNumber(root.minted) + " of " + Logic.formatNumber(root.collection.copies) + " claimed"
                color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(16)
            }
        }
        Text {
            objectName: "note"
            visible: root.note !== ""
            width: Math.min(parent.width, skin.px(680))
            textFormat: Text.PlainText
            text: root.note
            color: root.noteKind === "good" ? skin.good : root.noteKind === "bad" ? skin.alarm : skin.ink
            font.family: skin.sans; font.pixelSize: skin.px(16); wrapMode: Text.Wrap
        }
        Text {
            visible: root.pioneersMissing
            width: Math.min(parent.width, skin.px(680))
            textFormat: Text.PlainText
            text: "Minting needs the Logos Pioneers app. In Basecamp open Package Manager, then Manage Repositories, add the address below, and install Logos Pioneers from Applications."
            color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(16); lineHeight: 1.2; wrapMode: Text.Wrap
        }
        TextEdit {
            visible: root.pioneersMissing
            width: Math.min(parent.width, skin.px(680))
            readOnly: true; selectByMouse: true
            textFormat: TextEdit.PlainText
            text: Logic.PIONEERS_LIST
            color: skin.ink; selectionColor: skin.brass; selectedTextColor: skin.slate
            font.family: skin.sans; font.pixelSize: skin.px(15); wrapMode: TextEdit.WrapAnywhere
        }
        Text {
            width: Math.min(parent.width, skin.px(680))
            textFormat: Text.PlainText
            text: (root.drawn ? "You get one of the unclaimed ones, drawn at random after you mint. " : "") + "You pay only the network fee, in test LEZ. This is the LEZ testnet."
            color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(14); wrapMode: Text.Wrap
        }
    }
    component Traits: Column {
        id: traits
        property var item: null
        Repeater {
            model: traits.item ? Logic.traitRows(traits.item, root.items) : []
            Item {
                id: line
                width: traits.width
                height: Math.max(name.implicitHeight, value.implicitHeight) + 12
                Accessible.role: Accessible.StaticText
                Accessible.name: modelData.name + ": " + modelData.value + ", " + modelData.share
                Rectangle { visible: index > 0; width: parent.width; height: 1; color: skin.line }
                Text { id: name; y: 6; width: Math.min(line.width * 0.34, skin.px(150)); textFormat: Text.PlainText; text: modelData.name; color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(15); wrapMode: Text.Wrap }
                Text { id: value; x: name.width + 12; y: 6; width: line.width - x - share.implicitWidth - 12; textFormat: Text.PlainText; text: modelData.value; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(15); font.weight: Font.Medium; wrapMode: Text.Wrap }
                Text { id: share; y: 6; anchors.right: parent.right; textFormat: Text.PlainText; text: modelData.share; color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(15) }
            }
        }
    }

    // ── A series: the grid ──────────────────────────────────────────────
    // Small pictures, close together: as many as fit, and the rest of the width stays empty.
    GridView {
        id: grid
        objectName: "grid"
        visible: root.series && root.open < 0
        anchors.fill: parent
        anchors.leftMargin: root.edge; anchors.rightMargin: root.edge - gap
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        readonly property int gap: 8
        readonly property real room: width - gap
        readonly property int thumb: Logic.thumbSize(room < 460 ? Math.floor((room - gap * 2) / 3) : 120, root.items.length ? root.items[0] : null, Screen.devicePixelRatio || 1)
        readonly property int across: Math.max(1, Math.floor(width / (thumb + gap)))
        cellWidth: thumb + gap
        cellHeight: thumb + gap
        cacheBuffer: 400
        model: root.listed.length
        header: Column {
            width: grid.room
            topPadding: root.edge; bottomPadding: 16
            // A message makes the top taller: stay at the top if that is where the person is.
            property real was: height
            onHeightChanged: {
                if (grid.contentY <= -was + 2) Qt.callLater(grid.positionViewAtBeginning)
                was = height
            }
            Head { width: parent.width }
            Column {
                width: Math.min(parent.width, Math.max(grid.across * grid.cellWidth - grid.gap, 280))
                topPadding: 28
                spacing: 12
                Item {
                    width: parent.width
                    height: Math.max(heading.implicitHeight, refresh.height)
                    Text {
                        id: heading
                        objectName: "claimedLine"
                        anchors.left: parent.left; anchors.right: refresh.left; anchors.rightMargin: 12
                        anchors.verticalCenter: parent.verticalCenter
                        textFormat: Text.PlainText
                        text: root.minted < 0 ? "Claimed" : Logic.formatNumber(root.minted) + " of " + Logic.formatNumber(root.collection.copies) + " claimed"
                        color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(grid.room < 460 ? 21 : 24); font.weight: Font.DemiBold; wrapMode: Text.Wrap
                    }
                    CollectionButton {
                        id: refresh
                        objectName: "refreshButton"
                        anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                        look: skin
                        live: !root.reading
                        label: root.reading ? "Reading…" : "Refresh"
                        onChosen: { if (root.drawn) root.reading = true; root.readCount(); root.checkKept(); settle.restart() }
                        // No answer at all: the button comes back.
                        Timer { id: settle; interval: 15000; onTriggered: root.reading = false }
                    }
                }
                Rectangle {
                    width: parent.width; height: 4; radius: 2
                    color: skin.raised
                    Rectangle { height: parent.height; radius: 2; color: skin.brass; width: root.minted <= 0 ? 0 : Math.max(6, Math.min(parent.width, Math.round(parent.width * root.minted / root.collection.copies))) }
                }
                Row {
                    visible: root.owned.length > 0
                    spacing: 6
                    CollectionButton { objectName: "allButton"; look: skin; strong: !root.onlyOwned; label: "All"; onChosen: root.onlyOwned = false }
                    CollectionButton { objectName: "yoursButton"; look: skin; strong: root.onlyOwned; label: "Yours"; onChosen: root.onlyOwned = true }
                }
                Text {
                    objectName: "gridNote"
                    readonly property int behind: root.minted - root.shown.length
                    visible: text !== ""
                    width: parent.width
                    textFormat: Text.PlainText
                    text: root.minted === 0 ? "None claimed yet. Yours can be the first." : root.minted < 0 ? "The claimed ones show here. Logos Pioneers reads them from the chain."
                        : behind <= 0 ? "" : behind === 1 ? "1 more was just claimed. It shows here in a few minutes." : Logic.formatNumber(behind) + " more were just claimed. They show here in a few minutes."
                    color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(15); wrapMode: Text.Wrap
                }
            }
        }
        footer: Item { width: 1; height: root.edge - grid.gap }
        delegate: Item {
            id: cell
            required property int index
            readonly property int row: index < root.listed.length ? root.listed[index] : 0
            width: grid.cellWidth; height: grid.cellHeight
            CollectionThumb {
                width: grid.thumb; height: grid.thumb
                look: skin
                item: root.items[cell.row]
                number: cell.row + 1
                yours: root.yoursAt(cell.row)
                onChosen: root.open = cell.row
                onActiveFocusChanged: if (activeFocus) grid.positionViewAtIndex(cell.index, GridView.Contain)
            }
        }
    }
    CollectionScrollBar { visible: grid.visible && needed; target: grid; thumbColor: skin.dim }

    // ── One item of a series, or the one picture of an edition ──────────
    Flickable {
        id: page
        objectName: "page"
        visible: !root.series || root.open >= 0
        anchors.fill: parent
        contentHeight: sheet.height + root.edge * 2
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        readonly property var it: root.series ? (root.open >= 0 ? root.items[root.open] : null) : (root.items.length ? root.items[0] : null)
        readonly property bool wide: width >= 820
        onItChanged: contentY = 0
        Item {
            id: sheet
            x: root.edge; y: root.edge
            width: page.width - root.edge * 2
            height: Math.max(large.y + large.height, side.y + side.height)
            Item {
                id: nav
                visible: root.series
                width: parent.width
                height: visible ? skin.px(42) : 0
                readonly property bool tight: width < 460
                Row {
                    spacing: nav.tight ? 6 : 8
                    visible: root.listed.length > 1 && root.at >= 0
                    CollectionButton { objectName: "previousButton"; look: skin; label: "Previous"; tight: nav.tight; live: root.at > 0; onChosen: root.step(-1) }
                    CollectionButton { objectName: "nextButton"; look: skin; label: "Next"; tight: nav.tight; live: root.at < root.listed.length - 1; onChosen: root.step(1) }
                    Text { height: nav.height; verticalAlignment: Text.AlignVCenter; leftPadding: 6; textFormat: Text.PlainText; text: Logic.formatNumber(root.at + 1) + " of " + Logic.formatNumber(root.listed.length); color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(nav.tight ? 14 : 15) }
                }
                CollectionButton { objectName: "backButton"; anchors.right: parent.right; look: skin; label: "Close"; tight: nav.tight; onChosen: root.open = -1 }
            }
            Rectangle {
                id: large
                y: nav.height + (nav.visible ? 18 : 0)
                width: {
                    var tall = Math.max(160, page.height - y - root.edge * 2)
                    return Logic.thumbSize(page.wide ? Math.max(160, Math.min(sheet.width - 340, tall, 760)) : Math.min(sheet.width, 560), page.it, Screen.devicePixelRatio || 1)
                }
                height: width
                color: skin.raised
                CollectionPicture { anchors.fill: parent; look: skin; item: page.it }
            }
            Column {
                id: side
                x: page.wide ? large.width + 32 : 0
                y: page.wide ? large.y : large.y + large.height + 24
                width: Math.min(sheet.width - x, skin.px(560))
                spacing: 18
                Head { visible: !root.series; width: parent.width }
                Column {
                    visible: root.series
                    width: parent.width
                    spacing: 8
                    Flow {
                        id: title
                        width: parent.width
                        spacing: 10
                        readonly property bool yours: root.open >= 0 && root.yoursAt(root.open)
                        Text { id: called; width: Math.min(implicitWidth, title.width); textFormat: Text.PlainText; text: !page.it ? "" : root.got === root.open ? "You got " + page.it.name : page.it.name; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(26); font.weight: Font.DemiBold; wrapMode: Text.Wrap }
                        Item {
                            visible: title.yours
                            width: badge.width; height: called.height
                            Rectangle {
                                id: badge
                                objectName: "yoursBadge"
                                anchors.verticalCenter: parent.verticalCenter
                                radius: 4; color: skin.brass
                                width: word.implicitWidth + 14; height: word.implicitHeight + 6
                                Text { id: word; anchors.centerIn: parent; textFormat: Text.PlainText; text: "Yours"; color: skin.slate; font.family: skin.sans; font.pixelSize: skin.px(13); font.weight: Font.DemiBold }
                            }
                        }
                    }
                    Text {
                        visible: text !== ""
                        width: parent.width
                        readonly property int claim: root.drawn ? root.order.indexOf(root.open) + 1 : root.minted > root.open ? root.open + 1 : 0
                        textFormat: Text.PlainText
                        text: root.open < 0 ? "" : claim > 0 || title.yours ? (claim > 0 ? "Claim number " + Logic.formatNumber(claim) + "." : "") + (title.yours ? " It’s in Logos Pioneers under Collections." : "")
                            : root.drawn && !root.sure || root.minted < 0 ? "" : "Not claimed yet."
                        color: skin.dim
                        font.family: skin.sans; font.pixelSize: skin.px(16); wrapMode: Text.Wrap
                    }
                    Text { visible: text !== ""; width: parent.width; textFormat: Text.PlainText; text: root.again; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(16); wrapMode: Text.Wrap }
                }
                Column {
                    objectName: "shareBox"
                    visible: root.series && root.open >= 0 && root.shown.indexOf(root.open) >= 0
                    width: parent.width
                    spacing: 10
                    Flow {
                        width: parent.width
                        spacing: 10
                        CollectionButton { objectName: "saveButton"; look: skin; live: root.doing === ""; label: root.doing === "save" ? "Saving…" : "Download"; onChosen: root.share("save") }
                        CollectionButton { objectName: "xButton"; look: skin; live: root.doing === ""; label: root.doing === "x" ? "Opening…" : "Share on X"; onChosen: root.share("x") }
                        CollectionButton { objectName: "somewhereButton"; look: skin; live: root.doing === ""; label: root.doing === "somewhere" ? "Opening…" : "Share on Somewhere"; onChosen: root.share("somewhere") }
                    }
                    Text { objectName: "shareNote"; visible: text !== ""; width: parent.width; textFormat: Text.PlainText; text: root.shareNote; color: root.shareGood ? skin.good : skin.ink; font.family: skin.sans; font.pixelSize: skin.px(16); wrapMode: Text.Wrap }
                }
                Traits { width: parent.width; item: page.it }
            }
        }
    }
    CollectionScrollBar { visible: page.visible && needed; target: page; thumbColor: skin.dim }
    Keys.onEscapePressed: open = -1
    Keys.onLeftPressed: step(-1)
    Keys.onRightPressed: step(1)
    focus: true
}
