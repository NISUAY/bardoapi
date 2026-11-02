const { app, BrowserWindow, ipcMain } = require('electron'); // <--- ¡AQUÍ ESTÁ EL TRUCO!
const path = require('path');
const fs = require('fs');


let ventanaStaff;

function crearVentanaStaff() {
    ventanaStaff = new BrowserWindow({
        width: 1000,
        height: 600,
        minWidth: 1000,
        minHeight: 600,
        backgroundColor: '#141414', // Fondo gris oscuro industrial
        title: "Bardo Client - Panel de Staff",
        icon: path.join(__dirname, 'src/assets/icon.png'), // Por si le pones icono después
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            preload: path.join(__dirname, 'preload.js') // <--- NUEVA LÍNEA: Activa el pasaporte seguro
        }
    });

    ventanaStaff.setAspectRatio(1000 / 600);

    // Removemos la barra de menús clásica anticuada de Windows
    ventanaStaff.setMenuBarVisibility(false);

    // Carga el archivo visual de la administración
    ventanaStaff.loadFile('src/biblioteca.html');
}

app.whenReady().then(() => {
    crearVentanaStaff();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) crearVentanaStaff();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

// ======================================================================
// RECEPTOR DEL STAFF: FABRICANTE DE LA PIZARRA EN LA NUBE
// ======================================================================
ipcMain.handle('pizarra:guardar', async (_evento, datosInstancia) => {
    console.log('[CEREBRO STAFF] Recibidos datos del formulario visual:', datosInstancia);
    
    try {
        // Estructuramos el formato JSON universal idéntico al que leerá el launcher a futuro
        const manifiestoEstructurado = {
            actualizacionesLauncher: {
                versionActual: "1.0.0"
            },
            servidores: [
                {
                    id: "srv_01", // ID técnica inmutable base para las pruebas
                    nombre: datosInstancia.nombre || "Servidor Oficial",
                    activo: true,
                    versionMinecraft: datosInstancia.version,
                    requiereMods: datosInstancia.llevaMods,
                    cargadorMods: datosInstancia.llevaMods ? datosInstancia.cargador : "vanilla"
                }
            ]
        };

        // Definimos la ruta local donde se va a guardar la pizarra para el testeo
        const rutaPizarra = path.join(__dirname, 'manifiesto.json');

        // Escribimos el archivo de texto en tu disco duro formateado de forma hermosa (con 2 espacios)
        fs.writeFileSync(rutaPizarra, JSON.stringify(manifiestoEstructurado, null, 2), 'utf-8');
        
        console.log(`[CEREBRO STAFF] ¡Pizarra guardada con éxito en la raíz! Ruta: ${rutaPizarra}`);
        return { ok: true };

    } catch (error) {
        console.error('[CEREBRO STAFF] Error crítico al escribir el archivo:', error);
        throw error;
    }
});
