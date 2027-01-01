// One small picture in the grid: its number in the corner, gold when it is yours. A press opens it.
import QtQuick

Item {
    id: thumb
    property var look
    property var item: null
    property int number: 0
    property bool yours: false
    signal chosen()
    activeFocusOnTab: true
    scale: area.pressed ? 0.97 : 1
    Behavior on scale { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }
    Accessible.role: Accessible.Button
    Accessible.name: (item ? item.name : "") + (yours ? ", yours" : "")
    Keys.onReturnPressed: chosen()
    Keys.onSpacePressed: chosen()
    Rectangle { anchors.fill: parent; color: thumb.look.raised }
    CollectionPicture { anchors.fill: parent; look: thumb.look; item: thumb.item; most: 320 }
    // The same dark plate and white number in both themes, so it reads on any picture.
    Rectangle {
        x: 4; y: parent.height - height - 4
        width: label.implicitWidth + 10; height: label.implicitHeight + 2
        radius: 3
        color: thumb.yours ? thumb.look.brass : "#c0101010"
        Text { id: label; anchors.centerIn: parent; textFormat: Text.PlainText; text: "#" + thumb.number; color: thumb.yours ? thumb.look.slate : "#ffffff"; font.family: thumb.look.sans; font.pixelSize: thumb.look.px(12); font.weight: Font.DemiBold }
    }
    Rectangle {
        anchors.fill: parent
        color: "transparent"
        visible: thumb.activeFocus || area.containsMouse
        border.width: 2
        border.color: thumb.activeFocus ? thumb.look.brass : thumb.look.ink
    }
    MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: thumb.chosen() }
}
