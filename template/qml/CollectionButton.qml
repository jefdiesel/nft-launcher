// A button. `strong`: the main one on a screen.
import QtQuick

Rectangle {
    id: action
    property var look
    property string label: ""
    property bool strong: false
    property bool live: true
    property bool tight: false      // on a narrow window
    signal chosen()
    implicitWidth: words.implicitWidth + (tight ? 18 : 32)
    implicitHeight: action.look.px(42)
    radius: 6
    color: strong && live ? (area.containsMouse ? Qt.lighter(action.look.brass, 1.08) : action.look.brass) : (area.containsMouse && live ? action.look.raised : "transparent")
    border.width: strong && live && !activeFocus ? 0 : activeFocus ? 2 : 1
    border.color: activeFocus ? action.look.ink : action.look.line
    opacity: live ? 1 : 0.6
    activeFocusOnTab: live
    Accessible.role: Accessible.Button
    Accessible.name: label
    Keys.onReturnPressed: if (live) action.chosen()
    Keys.onSpacePressed: if (live) action.chosen()
    Text {
        id: words
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: action.label
        color: action.strong && action.live ? action.look.slate : action.look.ink
        font.family: action.look.sans; font.pixelSize: action.look.px(16); font.weight: Font.DemiBold
    }
    MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; enabled: action.live; cursorShape: Qt.PointingHandCursor; onClicked: action.chosen() }
}
