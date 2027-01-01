// A slim scrollbar for the grid and the page of one picture.
import QtQuick

Item {
    id: bar
    property Flickable target: null
    property color thumbColor: "#888888"
    readonly property bool needed: target !== null && target.contentHeight > target.height + 2
    readonly property real ratio: needed ? Math.min(1, target.height / target.contentHeight) : 1
    readonly property real thumbH: needed ? Math.max(32, Math.round(height * ratio)) : 0
    readonly property real maxTravel: Math.max(1, height - thumbH)
    readonly property real maxScroll: needed ? Math.max(1, target.contentHeight - target.height) : 1
    readonly property real scrollOffset: needed ? (target.contentY - target.originY) : 0
    readonly property real thumbY: needed ? Math.max(0, Math.min(maxTravel, (scrollOffset / maxScroll) * maxTravel)) : 0

    visible: needed
    width: 10
    anchors.top: target ? target.top : undefined
    anchors.bottom: target ? target.bottom : undefined
    anchors.right: parent ? parent.right : undefined
    anchors.rightMargin: 3
    anchors.topMargin: 2
    anchors.bottomMargin: 2
    z: 10

    Rectangle {
        id: thumb
        anchors.right: parent.right
        anchors.rightMargin: 2
        y: bar.thumbY
        width: dragArea.containsMouse || dragArea.pressed ? 6 : 4
        height: bar.thumbH
        radius: width / 2
        color: bar.thumbColor
        opacity: dragArea.pressed ? 0.8 : (dragArea.containsMouse || (bar.target && bar.target.moving)) ? 0.55 : 0.3
        Behavior on opacity { NumberAnimation { duration: 120 } }
    }

    MouseArea {
        id: dragArea
        anchors.fill: parent
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        property real pressY: 0
        property real startContentY: 0
        onPressed: function(mouse) {
            if (!bar.target) return
            if (mouse.y < thumb.y || mouse.y > thumb.y + thumb.height) {
                var targetThumbY = Math.max(0, Math.min(bar.maxTravel, mouse.y - bar.thumbH / 2))
                bar.target.contentY = bar.target.originY + (targetThumbY / bar.maxTravel) * bar.maxScroll
            }
            pressY = mouse.y
            startContentY = bar.target.contentY
        }
        onPositionChanged: function(mouse) {
            if (!pressed || !bar.target) return
            var dy = mouse.y - pressY
            var next = startContentY + (dy / bar.maxTravel) * bar.maxScroll
            bar.target.contentY = Math.max(bar.target.originY, Math.min(bar.target.originY + bar.maxScroll, next))
        }
    }
}
