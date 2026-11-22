const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('staffAPI', {
    enviarDatosPizarra(datos) {
        return ipcRenderer.invoke('pizarra:guardar', datos);
    },
    subirPizarraNube(datos) {
        return ipcRenderer.invoke('pizarra:subir-nube', datos);
    },
    leerManifiesto() {
        return ipcRenderer.invoke('pizarra:leer-manifiesto');
    }
});
