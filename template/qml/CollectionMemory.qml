// Remembers on this computer which copies were claimed from this app: [[number, holding account]].
// Loaded on the side: without it the app works, and knows only the claims made since it opened.
import QtQuick
import QtQuick.LocalStorage

Item {
    function table(use) {
        LocalStorage.openDatabaseSync("nft-collections", "", "Claims made from collection apps", 100000).transaction(function (t) {
            t.executeSql("CREATE TABLE IF NOT EXISTS mine (config TEXT, number INTEGER, holding TEXT, PRIMARY KEY (config, number))")
            use(t)
        })
    }
    function load(config) {
        var out = []
        try {
            table(function (t) {
                var found = t.executeSql("SELECT number, holding FROM mine WHERE config = ? ORDER BY number", [config]).rows
                for (var i = 0; i < found.length; i++) out.push([Number(found.item(i).number), String(found.item(i).holding || "")])
            })
        } catch (e) { return [] }
        return out
    }
    function keep(config, number, holding) {
        try { table(function (t) { t.executeSql("INSERT OR REPLACE INTO mine VALUES (?, ?, ?)", [config, number, holding]) }) } catch (e) { }
    }
}
