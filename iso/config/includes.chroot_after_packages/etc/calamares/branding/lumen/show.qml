/* Diaporama affiché pendant l'installation de Lumen OS. */
import QtQuick 2.15
import calamares.slideshow 1.0

Presentation {
    id: presentation

    function nextSlide() { presentation.goToNextSlide(); }

    Timer {
        id: advanceTimer
        interval: 7000
        running: presentation.activatedInCalamares
        repeat: true
        onTriggered: nextSlide()
    }

    Repeater {
        model: [
            ["Bienvenue dans Lumen OS", "Un bureau clair et rapide, entièrement en français."],
            ["Vos programmes .exe", "Double-cliquez sur un fichier .exe dans Fichiers pour l’installer : il apparaît ensuite dans le menu Démarrer."],
            ["Des milliers d’applis", "Navigateur, bureautique, musique, jeux : tout s’installe depuis le Terminal ou en programme .exe."],
            ["Presque fini", "Lumen OS s’installe. L’ordinateur redémarrera ensuite directement sur votre bureau."]
        ]
        Slide {
            Rectangle {
                anchors.fill: parent
                color: "#0d3f47"
                Column {
                    anchors.centerIn: parent
                    width: parent.width * 0.8
                    spacing: 18
                    Image { source: "logo.png"; width: 96; height: 96; anchors.horizontalCenter: parent.horizontalCenter; fillMode: Image.PreserveAspectFit }
                    Text { text: modelData[0]; color: "#ffffff"; font.pixelSize: 26; font.bold: true; width: parent.width; horizontalAlignment: Text.AlignHCenter; wrapMode: Text.WordWrap }
                    Text { text: modelData[1]; color: "#d8ecec"; font.pixelSize: 16; width: parent.width; horizontalAlignment: Text.AlignHCenter; wrapMode: Text.WordWrap }
                }
            }
        }
    }

    function onActivate() { presentation.currentSlide = 0; }
    function onLeave() { }
}
