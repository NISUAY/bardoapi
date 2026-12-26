const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const AdmZip = require('adm-zip');

app.setName('BardoAPI');
app.setAppUserModelId('com.bardoclient.api');
const NOMBRE_APLICACION = 'BardoAPI';
const GITHUB_TOKEN = process.env.BARDO_GITHUB_TOKEN || '';
const GITHUB_OWNER = 'NISUAY';
const GITHUB_REPO = 'bardoclient';
const GITHUB_API_BASE = 'https://api.github.com/repos/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/contents/';
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/' + GITHUB_OWNER + '/' + GITHUB_REPO + '/main/';
const ARCHIVO_INSTANCIAS = 'instancias.json';
const ARCHIVO_ACCESO = 'access.json';
const ARCHIVO_INSTANCIAS_LEGADO = 'manifiesto.json';
const DIRECTORIO_DATOS = path.join(app.getPath('userData'), 'staff-cache');
const MAX_ARCHIVO_BYTES = 90 * 1024 * 1024;
const OVERRIDES_PERMITIDOS = new Set(['mods', 'config', 'resourcepacks', 'shaderpacks', 'kubejs', 'scripts', 'defaultconfigs', 'datapacks']);
const NICK_VALIDO = /^[A-Za-z0-9_]{3,16}$/;

let ventanaStaff = null;
let ventanaEditor = null;

function opcionesWeb() {
    return { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') };
}
function crearVentanaStaff() {
    ventanaStaff = new BrowserWindow({
        width: 1000, height: 600, minWidth: 1000, minHeight: 600,
        backgroundColor: '#141414', title: NOMBRE_APLICACION,
        icon: path.join(__dirname, 'src/assets/icon.png'), webPreferences: opcionesWeb()
    });
    ventanaStaff.setAspectRatio(1000 / 600);
    ventanaStaff.setMenuBarVisibility(false);
    ventanaStaff.webContents.on('page-title-updated', evento => { evento.preventDefault(); ventanaStaff.setTitle(NOMBRE_APLICACION); });
    ventanaStaff.maximize();
    ventanaStaff.loadFile(path.join(__dirname, 'src', 'biblioteca.html'));
}
async function abrirEditorInstancia(parent, idInstancia = null) {
    if (ventanaEditor && !ventanaEditor.isDestroyed()) { ventanaEditor.focus(); return; }
    const id = typeof idInstancia === 'string' ? idInstancia.trim() : '';
    if (id && !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('El ID de la instancia no es válido.');
    const titulo = (id ? 'Editar instancia' : 'Nueva instancia') + ' - ' + NOMBRE_APLICACION;
    ventanaEditor = new BrowserWindow({
        parent: parent || ventanaStaff, modal: true, width: 820, height: 470, minWidth: 760, minHeight: 460,
        resizable: true, maximizable: true, autoHideMenuBar: true, backgroundColor: '#1c1c1c',
        title: titulo, icon: path.join(__dirname, 'src/assets/icon.png'), webPreferences: opcionesWeb()
    });
    ventanaEditor.setMenuBarVisibility(false);
    ventanaEditor.webContents.on('page-title-updated', evento => { evento.preventDefault(); ventanaEditor.setTitle(titulo); });
    ventanaEditor.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    ventanaEditor.on('closed', () => { ventanaEditor = null; });
    await ventanaEditor.loadFile(path.join(__dirname, 'src', 'crear.html'), { query: id ? { edit: id } : {} });
}

function headersGitHub() {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': NOMBRE_APLICACION };
    if (GITHUB_TOKEN) headers.Authorization = 'Bearer ' + GITHUB_TOKEN;
    return headers;
}
function rutaLocal(nombre) { return path.join(DIRECTORIO_DATOS, nombre); }
async function asegurarCache() { await fs.promises.mkdir(DIRECTORIO_DATOS, { recursive: true }); }
async function leerArchivoRemoto(nombre) {
    const respuesta = await fetch(GITHUB_API_BASE + encodeURIComponent(nombre), { headers: headersGitHub(), cache: 'no-store' });
    if (respuesta.status === 404) return null;
    if (!respuesta.ok) throw new Error('GitHub rechazó la lectura de ' + nombre + ' (' + respuesta.status + ').');
    const archivo = await respuesta.json();
    return { sha: archivo.sha, data: Buffer.from(String(archivo.content || '').replace(/\s/g, ''), 'base64').toString('utf8') };
}
async function escribirArchivoRemoto(nombre, contenido, mensaje) {
    if (!GITHUB_TOKEN) throw new Error('Falta BARDO_GITHUB_TOKEN. Configúralo antes de publicar.');
    const actual = await leerArchivoRemoto(nombre);
    const cuerpo = { message: mensaje, content: Buffer.from(contenido).toString('base64') };
    if (actual?.sha) cuerpo.sha = actual.sha;
    const respuesta = await fetch(GITHUB_API_BASE + nombre.split('/').map(encodeURIComponent).join('/'), {
        method: 'PUT', headers: headersGitHub(), body: JSON.stringify(cuerpo)
    });
    if (!respuesta.ok) {
        const detalle = await respuesta.json().catch(() => ({}));
        throw new Error(detalle.message || 'GitHub rechazó la publicación de ' + nombre + ' (' + respuesta.status + ').');
    }
    return respuesta.json();
}
async function leerJson(nombre, fabrica) {
    try {
        const remoto = await leerArchivoRemoto(nombre);
        if (remoto) {
            const valor = JSON.parse(remoto.data);
            await asegurarCache(); await fs.promises.writeFile(rutaLocal(nombre), JSON.stringify(valor, null, 2), 'utf8');
            return valor;
        }
    } catch (error) {
        try { return JSON.parse(await fs.promises.readFile(rutaLocal(nombre), 'utf8')); } catch { throw error; }
    }
    try { return JSON.parse(await fs.promises.readFile(rutaLocal(nombre), 'utf8')); } catch { return fabrica(); }
}
async function escribirJsonLocal(nombre, valor) {
    await asegurarCache();
    await fs.promises.writeFile(rutaLocal(nombre), JSON.stringify(valor, null, 2), 'utf8');
}

function normalizarInstancia(valor) {
    const id = String(valor?.id || '').trim();
    const nombre = String(valor?.nombre || '').trim();
    if (!id || !nombre) return null;
    const mcVersion = String(valor.mcVersion || valor.versionMinecraft || '').trim();
    const loader = String(valor.loader || valor.cargadorMods || (valor.requiereMods ? 'mods' : 'vanilla')).trim().toLowerCase();
    return {
        id, nombre, mcVersion: mcVersion || '—', loader, loaderVersion: String(valor.loaderVersion || '').trim(),
        iconUrl: String(valor.iconUrl || '').trim(), visible: valor.visible ?? valor.activo !== false,
        downloadUrl: String(valor.downloadUrl || '').trim(), hash: String(valor.hash || '').trim(),
        files: Array.isArray(valor.files) ? valor.files.map(file => ({
            path: String(file?.path || ''), download: String(file?.download || ''),
            sha1: String(file?.sha1 || ''), sha512: String(file?.sha512 || '')
        })).filter(file => file.path) : [],
        overrides: Array.isArray(valor.overrides) ? valor.overrides.map(String) : []
    };
}
async function leerInstancias() {
    const documento = await leerJson(ARCHIVO_INSTANCIAS, () => ({ version: 1, instancias: [] }));
    let fuente = Array.isArray(documento.instancias) ? documento.instancias : (Array.isArray(documento.servidores) ? documento.servidores : []);
    // Migración de lectura: conserva visibles las instancias publicadas con el manifiesto previo
    // hasta que la primera edición cree instancias.json.
    if (!fuente.length) {
        const legado = await leerJson(ARCHIVO_INSTANCIAS_LEGADO, () => ({ servidores: [] }));
        fuente = Array.isArray(legado.servidores) ? legado.servidores : [];
    }
    return fuente.map(normalizarInstancia).filter(Boolean);
}
async function guardarInstancias(instancias) {
    const documento = { version: 1, instancias };
    await escribirArchivoRemoto(ARCHIVO_INSTANCIAS, JSON.stringify(documento, null, 2), 'Actualizar instancias desde BardoAPI');
    await escribirJsonLocal(ARCHIVO_INSTANCIAS, documento);
}
function normalizarAcceso(valor) {
    const limpiar = lista => [...new Set((Array.isArray(lista) ? lista : []).map(nick => String(nick).trim()).filter(nick => NICK_VALIDO.test(nick)))];
    return { moderadores: limpiar(valor?.moderadores), jugadores: limpiar(valor?.jugadores) };
}
async function leerAcceso() { return normalizarAcceso(await leerJson(ARCHIVO_ACCESO, () => ({ moderadores: [], jugadores: [] }))); }
async function guardarAcceso(acceso) {
    const limpio = normalizarAcceso(acceso);
    await escribirArchivoRemoto(ARCHIVO_ACCESO, JSON.stringify(limpio, null, 2), 'Actualizar control de acceso desde BardoAPI');
    await escribirJsonLocal(ARCHIVO_ACCESO, limpio);
    return limpio;
}

async function seleccionarMrpack() {
    const resultado = await dialog.showOpenDialog(ventanaEditor || ventanaStaff, {
        title: 'Seleccionar modpack de Modrinth',
        filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }],
        properties: ['openFile']
    });
    return resultado.canceled ? { ok: false } : { ok: true, ruta: resultado.filePaths[0] };
}
function rutaSeguraDentroDeOverrides(nombre) {
    const normalizada = String(nombre || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizada.startsWith('overrides/') || normalizada.includes('../')) return false;
    const relativo = normalizada.slice('overrides/'.length);
    const raiz = relativo.split('/')[0].toLowerCase();
    return Boolean(relativo) && OVERRIDES_PERMITIDOS.has(raiz);
}
function leerIndiceMrpack(rutaMrpack) {
    const ruta = path.resolve(String(rutaMrpack || ''));
    if (path.extname(ruta).toLowerCase() !== '.mrpack') throw new Error('Selecciona un archivo .mrpack válido.');
    const zip = new AdmZip(ruta);
    const entradaIndice = zip.getEntry('modrinth.index.json');
    if (!entradaIndice) throw new Error('El .mrpack no contiene modrinth.index.json.');
    let indice;
    try { indice = JSON.parse(entradaIndice.getData().toString('utf8')); }
    catch { throw new Error('modrinth.index.json no tiene JSON válido.'); }
    if (!indice || typeof indice !== 'object' || !Array.isArray(indice.files)) throw new Error('El índice de Modrinth no contiene archivos válidos.');
    const deps = indice.dependencies && typeof indice.dependencies === 'object' ? indice.dependencies : {};
    const loader = ['fabric-loader', 'forge', 'neoforge', 'quilt-loader'].find(nombre => typeof deps[nombre] === 'string') || 'vanilla';
    const loaderVersion = loader === 'vanilla' ? '' : String(deps[loader] || '');
    const archivos = indice.files.map(archivo => ({
        path: String(archivo?.path || '').replace(/\\/g, '/'),
        download: Array.isArray(archivo?.downloads) ? String(archivo.downloads[0] || '') : '',
        sha1: String(archivo?.hashes?.sha1 || ''),
        sha512: String(archivo?.hashes?.sha512 || '')
    })).filter(archivo => archivo.path);
    const mods = archivos.filter(archivo => /^mods\/.+\.jar$/i.test(archivo.path));
    const overrides = zip.getEntries().filter(entrada => !entrada.isDirectory && rutaSeguraDentroDeOverrides(entrada.entryName)).map(entrada => entrada.entryName);
    return {
        ruta, nombreCarpeta: path.basename(ruta, '.mrpack'), mcVersion: String(deps.minecraft || '—'),
        loader, loaderVersion, archivos, mods, overrides, indice
    };
}
function inspeccionarMrpack(ruta) {
    const datos = leerIndiceMrpack(ruta);
    return {
        ok: true, ruta: datos.ruta, nombreCarpeta: datos.nombreCarpeta, mcVersion: datos.mcVersion,
        loader: datos.loader, loaderVersion: datos.loaderVersion, mods: datos.mods,
        overrides: datos.overrides
    };
}
function empaquetarMrpackSeguro(rutaMrpack) {
    const datos = leerIndiceMrpack(rutaMrpack);
    const origen = new AdmZip(rutaMrpack);
    const destino = new AdmZip();
    destino.addFile('modrinth.index.json', Buffer.from(JSON.stringify(datos.indice, null, 2), 'utf8'));
    for (const nombre of datos.overrides) destino.addFile(nombre, origen.getEntry(nombre).getData());
    const buffer = destino.toBuffer();
    if (buffer.length > MAX_ARCHIVO_BYTES) throw new Error('El paquete supera 90 MB. Reduce los overrides antes de publicar.');
    return { buffer, datos };
}
function leerDataUrlImagen(dataUrl) {
    const match = /^data:image\/(png|jpeg);base64,([a-z0-9+/=]+)$/i.exec(String(dataUrl || ''));
    if (!match) return null;
    const data = Buffer.from(match[2], 'base64');
    if (data.length > 2 * 1024 * 1024) throw new Error('El ícono supera 2 MB.');
    return { extension: match[1] === 'jpeg' ? 'jpg' : 'png', data };
}
function slug(texto) { return String(texto).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }

app.whenReady().then(() => { crearVentanaStaff(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) crearVentanaStaff(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('ventana:abrir-editor', async (evento, id) => { await abrirEditorInstancia(BrowserWindow.fromWebContents(evento.sender) || ventanaStaff, id); return { ok: true }; });
ipcMain.handle('ventana:cerrar-editor', evento => { const editor = BrowserWindow.fromWebContents(evento.sender); if (editor && editor === ventanaEditor) editor.close(); return { ok: true }; });
ipcMain.handle('ventana:editor-guardado', evento => { const editor = BrowserWindow.fromWebContents(evento.sender); if (!editor || editor !== ventanaEditor) return { ok: false }; ventanaStaff?.webContents.send('biblioteca:refrescar'); editor.close(); return { ok: true }; });
ipcMain.handle('instancias:leer', async () => { try { return { ok: true, instancias: await leerInstancias() }; } catch (error) { return { ok: false, instancias: [], error: error.message }; } });
ipcMain.handle('mrpack:seleccionar', seleccionarMrpack);
ipcMain.handle('mrpack:inspeccionar', async (_evento, ruta) => { try { return inspeccionarMrpack(ruta); } catch (error) { return { ok: false, error: error.message }; } });
ipcMain.handle('instancias:guardar', async (_evento, datos) => {
    try {
        const nombre = String(datos?.nombre || '').trim();
        if (!nombre) throw new Error('Indica un nombre para la instancia.');
        const id = String(datos?.id || '').trim() || ('ins_' + slug(nombre) + '_' + crypto.randomBytes(3).toString('hex'));
        const instancias = await leerInstancias();
        const existente = instancias.find(instancia => instancia.id === id);
        let paquete = null;
        let inspeccion = null;
        let downloadUrl = existente?.downloadUrl || '';
        let hash = existente?.hash || '';
        let files = existente?.files || [];
        let overrides = existente?.overrides || [];
        if (datos?.rutaMrpack) {
            inspeccion = inspeccionarMrpack(datos.rutaMrpack);
            paquete = empaquetarMrpackSeguro(inspeccion.ruta);
            hash = crypto.createHash('sha256').update(paquete.buffer).digest('hex');
            const archivoMrpack = 'instances/' + id + '/' + hash + '.mrpack';
            await escribirArchivoRemoto(archivoMrpack, paquete.buffer, 'Publicar modpack de ' + nombre);
            downloadUrl = GITHUB_RAW_BASE + archivoMrpack;
            files = paquete.datos.archivos;
            overrides = paquete.datos.overrides;
        } else if (!existente) {
            throw new Error('Selecciona un archivo .mrpack antes de guardar una instancia nueva.');
        }
        let iconUrl = String(datos?.iconUrl || '').trim();
        const icono = leerDataUrlImagen(datos?.iconoDataUrl);
        if (icono) {
            const archivoIcono = 'instances/' + id + '/icon.' + icono.extension;
            await escribirArchivoRemoto(archivoIcono, icono.data, 'Actualizar icono de ' + nombre);
            iconUrl = GITHUB_RAW_BASE + archivoIcono;
        }
        const entrada = {
            id, nombre, mcVersion: inspeccion?.mcVersion || existente.mcVersion,
            loader: inspeccion?.loader || existente.loader,
            loaderVersion: inspeccion?.loaderVersion || existente.loaderVersion,
            iconUrl, visible: Boolean(datos?.visible), downloadUrl, hash, files, overrides
        };
        const indice = instancias.findIndex(instancia => instancia.id === id);
        if (indice >= 0) instancias[indice] = entrada; else instancias.push(entrada);
        await guardarInstancias(instancias);
        return { ok: true, instancia: entrada };
    } catch (error) { console.error('[BardoAPI] Error al guardar instancia:', error.message); return { ok: false, error: error.message }; }
});
ipcMain.handle('acceso:leer', async () => { try { return { ok: true, acceso: await leerAcceso() }; } catch (error) { return { ok: false, error: error.message, acceso: { moderadores: [], jugadores: [] } }; } });
ipcMain.handle('acceso:guardar', async (_evento, acceso) => { try { return { ok: true, acceso: await guardarAcceso(acceso) }; } catch (error) { return { ok: false, error: error.message }; } });
