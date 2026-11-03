const { app, BrowserWindow, ipcMain } = require('electron'); // <--- ¡AQUÍ ESTÁ EL TRUCO!
const path = require('path');
const fs = require('fs');

// Configuración de publicación. Nunca guardes un PAT real en el código fuente.
const GITHUB_TOKEN = process.env.BARDO_GITHUB_TOKEN || '';
const GITHUB_OWNER = 'NISUAY';
const GITHUB_REPO = 'bardoclient';
const GITHUB_MANIFEST_PATH = 'manifiesto.json';
const GITHUB_CONTENTS_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_MANIFEST_PATH}`;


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

function crearManifiesto(datosInstancia) {
    if (!datosInstancia || typeof datosInstancia !== 'object') {
        throw new Error('Los datos de la instancia no son válidos.');
    }

    const nombre = String(datosInstancia.nombre || '').trim();
    const versionMinecraft = String(datosInstancia.version || '').trim();
    const requiereMods = Boolean(datosInstancia.llevaMods);
    const cargadorMods = requiereMods ? String(datosInstancia.cargador || '').trim() : 'vanilla';

    if (!nombre || !versionMinecraft || (requiereMods && !cargadorMods)) {
        throw new Error('Completa el nombre, la versión y el cargador de mods cuando corresponda.');
    }

    return {
        actualizacionesLauncher: { versionActual: '1.0.0' },
        servidores: [{
            id: 'srv_01',
            nombre,
            activo: true,
            versionMinecraft,
            requiereMods,
            cargadorMods
        }]
    };
}

function crearCabecerasGitHub() {
    return {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'BardoStaff'
    };
}

async function obtenerShaRemoto() {
    const respuesta = await fetch(GITHUB_CONTENTS_URL, { headers: crearCabecerasGitHub() });

    if (respuesta.status === 404) return null;
    if (!respuesta.ok) {
        throw new Error(`GitHub rechazó la lectura del manifiesto (${respuesta.status}).`);
    }

    const archivo = await respuesta.json();
    if (!archivo.sha) throw new Error('GitHub no devolvió el SHA del manifiesto existente.');
    return archivo.sha;
}

async function publicarManifiestoEnGitHub(manifiesto) {
    if (!GITHUB_TOKEN) {
        throw new Error('Falta BARDO_GITHUB_TOKEN. Configúralo como variable de entorno antes de iniciar BardoStaff.');
    }

    const sha = await obtenerShaRemoto();
    const contenido = Buffer.from(JSON.stringify(manifiesto, null, 2), 'utf8').toString('base64');
    const cuerpo = {
        message: 'Actualizar manifiesto desde BardoStaff',
        content: contenido
    };
    if (sha) cuerpo.sha = sha;

    const respuesta = await fetch(GITHUB_CONTENTS_URL, {
        method: 'PUT',
        headers: crearCabecerasGitHub(),
        body: JSON.stringify(cuerpo)
    });

    if (!respuesta.ok) {
        const detalle = await respuesta.json().catch(() => ({}));
        throw new Error(detalle.message || `GitHub rechazó la publicación (${respuesta.status}).`);
    }

    return respuesta.json();
}

// Persistencia local útil para pruebas sin red.
ipcMain.handle('pizarra:guardar', async (_evento, datosInstancia) => {
    const manifiesto = crearManifiesto(datosInstancia);
    const rutaPizarra = path.join(__dirname, GITHUB_MANIFEST_PATH);
    await fs.promises.writeFile(rutaPizarra, JSON.stringify(manifiesto, null, 2), 'utf8');
    return { ok: true, ruta: rutaPizarra };
});

// Publicación asíncrona en GitHub Contents API: crea o actualiza el manifiesto.
ipcMain.handle('pizarra:subir-nube', async (_evento, datosInstancia) => {
    try {
        const manifiesto = crearManifiesto(datosInstancia);
        const resultado = await publicarManifiestoEnGitHub(manifiesto);
        return { ok: true, sha: resultado.content?.sha || null };
    } catch (error) {
        console.error('[CEREBRO STAFF] Error al publicar manifiesto:', error.message);
        return { ok: false, error: error.message };
    }
});
