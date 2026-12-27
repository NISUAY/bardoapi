const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('staffAPI', {
    leerInstancias() { return ipcRenderer.invoke('instancias:leer'); },
    guardarInstancia(datos) { return ipcRenderer.invoke('instancias:guardar', datos); },
    eliminarInstancia(id) { return ipcRenderer.invoke('instancias:eliminar', id); },
    seleccionarMrpack() { return ipcRenderer.invoke('mrpack:seleccionar'); },
    inspeccionarMrpack(ruta) { return ipcRenderer.invoke('mrpack:inspeccionar', ruta); },
    rutaArchivo(file) {
        try { return webUtils.getPathForFile(file); } catch { return ''; }
    },
    leerAcceso() { return ipcRenderer.invoke('acceso:leer'); },
    guardarAcceso(acceso) { return ipcRenderer.invoke('acceso:guardar', acceso); },
    abrirEditor(idInstancia = null) {
        return ipcRenderer.invoke('ventana:abrir-editor', idInstancia);
    },
    cerrarEditorGuardado() {
        return ipcRenderer.invoke('ventana:editor-guardado');
    },
    cerrarEditor() {
        return ipcRenderer.invoke('ventana:cerrar-editor');
    },
    onBibliotecaRefrescar(callback) {
        if (typeof callback !== 'function') return () => {};
        const listener = () => callback();
        ipcRenderer.on('biblioteca:refrescar', listener);
        return () => ipcRenderer.removeListener('biblioteca:refrescar', listener);
    }
});
