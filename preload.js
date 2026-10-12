const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('staffAPI', {
    enviarDatosPizarra(datos) {
        return ipcRenderer.invoke('pizarra:guardar', datos);
    }
});
