// An NFT collection. Made with nft-launcher: the words, pictures and traits are in data.mjs.
// Logos Pioneers does the minting: this app asks it, holds no keys and sends nothing itself.
import QtQuick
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
    readonly property var mineRows: claims.map(function (c) { return c[1] })
    property int watch: 0               // looks left at the usual moment for a claim's block to be replaced
    property string again: ""           // said when a piece was drawn again
    // What the grid shows: the claimed ones only.
    readonly property var shown: series ? Logic.shownPieces(newest, minted, drawn, drawn ? mineRows : mine.map(function (n) { return n - 1 }), items.length) : []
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
        claims = claims.concat([[number, row]])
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
    function yoursAt(row) { return drawn ? mineRows.indexOf(row) >= 0 : mine.indexOf(row + 1) >= 0 }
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
    function step(by) {
        if (open < 0 || shown.length === 0) return
        open = shown[(Math.max(0, shown.indexOf(open)) + by + shown.length) % shown.length]
    }

    Component.onCompleted: readCount()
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
                label: root.soldOut ? "All claimed" : root.asking ? "Waiting for Logos Pioneers…" : root.mine.length > 0 ? "Mint another" : "Mint for free"
                onChosen: root.mint()
            }
            Text {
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
        spacing: 0
        Repeater {
            model: traits.item ? Logic.traitRows(traits.item, root.items) : []
            Column {
                width: traits.width
                spacing: 2
                topPadding: 10; bottomPadding: 10
                Text { width: parent.width; textFormat: Text.PlainText; text: modelData.name; color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(14); wrapMode: Text.Wrap }
                Item {
                    width: parent.width; height: Math.max(value.height, share.height)
                    Text { id: value; width: parent.width - share.width - 12; textFormat: Text.PlainText; text: modelData.value; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(17); font.weight: Font.Medium; wrapMode: Text.Wrap }
                    Text { id: share; anchors.right: parent.right; textFormat: Text.PlainText; text: modelData.share; color: skin.dim; font.family: skin.sans; font.pixelSize: skin.px(14) }
                }
                Rectangle { width: parent.width; height: 1; color: skin.line }
            }
        }
    }

    // ── A series: the grid ──────────────────────────────────────────────
    GridView {
        id: grid
        objectName: "grid"
        visible: root.series && root.open < 0
        anchors.fill: parent
        anchors.leftMargin: root.edge; anchors.rightMargin: root.edge - gap
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        readonly property int gap: 14
        readonly property int across: Math.max(2, Math.floor(width / skin.px(190)))
        cellWidth: Math.floor(width / across)
        cellHeight: cellWidth - gap + skin.px(54)
        cacheBuffer: 400
        model: root.shown.length
        header: Column {
            width: grid.width - grid.gap
            topPadding: root.edge; bottomPadding: 26
            // A message makes the top taller: stay at the top if that is where the person is.
            property real was: height
            onHeightChanged: {
                if (grid.contentY <= -was + 2) Qt.callLater(grid.positionViewAtBeginning)
                was = height
            }
            Head { width: parent.width }
            Text {
                objectName: "claimedLine"
                topPadding: 26
                width: Math.min(parent.width, skin.px(680))
                textFormat: Text.PlainText
                text: root.shown.length > 0 ? "Claimed so far, newest first" : root.minted === 0 ? "None claimed yet. Yours can be the first."
                    : "The claimed ones show here. Logos Pioneers reads them from the chain."
                color: root.shown.length > 0 ? skin.ink : skin.dim
                font.family: skin.sans; font.pixelSize: skin.px(root.shown.length > 0 ? 18 : 16); wrapMode: Text.Wrap
            }
        }
        footer: Item { width: 1; height: root.edge }
        delegate: Item {
            id: cell
            required property int index
            readonly property int row: index < root.shown.length ? root.shown[index] : 0
            readonly property var it: root.items[row]
            readonly property bool yours: root.drawn ? root.mineRows.indexOf(row) >= 0 : root.mine.indexOf(row + 1) >= 0
            width: grid.cellWidth - grid.gap
            height: grid.cellHeight
            activeFocusOnTab: true
            Accessible.role: Accessible.Button
            Accessible.name: it.name
            Keys.onReturnPressed: root.open = cell.row
            Keys.onSpacePressed: root.open = cell.row
            onActiveFocusChanged: if (activeFocus) grid.positionViewAtIndex(index, GridView.Contain)
            Rectangle {
                id: frame
                width: parent.width; height: width
                radius: 6
                color: skin.raised
                border.width: cell.activeFocus ? 2 : cellArea.containsMouse ? 1 : 0
                border.color: cell.activeFocus ? skin.brass : skin.dim
                CollectionPicture { anchors.fill: parent; anchors.margins: 6; look: skin; item: cell.it; most: 480 }
            }
            Text { id: cellName; anchors.top: frame.bottom; anchors.topMargin: 7; width: parent.width; textFormat: Text.PlainText; text: cell.it.name; elide: Text.ElideRight; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(15); font.weight: Font.Medium }
            Text { anchors.top: cellName.bottom; width: parent.width; textFormat: Text.PlainText; text: cell.yours ? "Yours" : ""; color: cell.yours ? skin.good : skin.dim; font.family: skin.sans; font.pixelSize: skin.px(14) }
            MouseArea { id: cellArea; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: root.open = cell.row }
        }
    }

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
            Flow {
                id: nav
                visible: root.series
                width: parent.width
                height: visible ? implicitHeight : 0
                spacing: 10
                CollectionButton { objectName: "backButton"; look: skin; label: "‹  Back"; onChosen: root.open = -1 }
                CollectionButton { look: skin; label: "Previous"; live: root.shown.length > 1; onChosen: root.step(-1) }
                CollectionButton { look: skin; label: "Next"; live: root.shown.length > 1; onChosen: root.step(1) }
            }
            Rectangle {
                id: large
                y: nav.height + (nav.visible ? 20 : 0)
                width: page.wide ? Math.min(Math.floor(parent.width * 0.55), 640) : Math.min(parent.width, 560)
                height: width
                radius: 6
                color: skin.raised
                CollectionPicture { anchors.fill: parent; anchors.margins: 10; look: skin; item: page.it }
            }
            Column {
                id: side
                x: page.wide ? large.width + 36 : 0
                y: page.wide ? large.y : large.y + large.height + 24
                width: Math.min(sheet.width - x, skin.px(560))
                spacing: 18
                Head { visible: !root.series; width: parent.width }
                Column {
                    visible: root.series
                    width: parent.width
                    spacing: 8
                    Text { width: parent.width; textFormat: Text.PlainText; text: !page.it ? "" : root.got === root.open ? "You got " + page.it.name : page.it.name; color: skin.ink; font.family: skin.sans; font.pixelSize: skin.px(28); font.weight: Font.DemiBold; wrapMode: Text.Wrap }
                    Text {
                        visible: text !== ""
                        width: parent.width
                        readonly property bool yours: root.drawn ? root.mineRows.indexOf(root.open) >= 0 : root.mine.indexOf(root.open + 1) >= 0
                        textFormat: Text.PlainText
                        text: root.drawn ? (yours ? "It’s yours, in Logos Pioneers under Collections." : root.taken[root.open] === true ? "Claimed." : root.sure ? "Not claimed yet." : "")
                            : "Number " + Logic.formatNumber(root.open + 1) + " of " + Logic.formatNumber(root.items.length) + (yours ? ". It’s yours, in Logos Pioneers under Collections." : root.minted < 0 ? "" : root.minted > root.open ? ". Claimed." : root.minted === root.open ? ". Next to be claimed." : ". Not claimed yet.")
                        color: yours ? skin.good : skin.dim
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
    Keys.onEscapePressed: open = -1
    Keys.onLeftPressed: step(-1)
    Keys.onRightPressed: step(1)
    focus: true
}
