/** English texts. Every key needs a Spanish text below; TypeScript enforces it. */
export const en = {
  // App shell and toasts
  navAria: "Screens",
  navReceive: "Receive",
  navHistory: "History",
  navSettings: "Settings",
  navDesign: "Design",
  toastReceived: "Received {name}",
  toastSettingsSaved: "Settings saved",
  toastReceiverRestarted: "The receiver restarted.",
  close: "Close",
  dismiss: "Dismiss",
  cancel: "Cancel",
  show: "Show",
  showInFolder: "Show {name} in folder",

  // Receive
  receiveReady: "Ready to receive files",
  receiveNotReceiving: "Not receiving",
  receiveOpenOn: "On the phone or other PC, open:",
  kindIphoneUsb: "iPhone · USB cable",
  kindNetwork: "Wi-Fi / network",
  noNetwork: "No network found. Connect to Wi-Fi, a cable, or turn on the iPhone hotspot.",
  iphoneHint:
    "iPhone by cable: turn on Personal Hotspot and plug it in. Its 172.20.10.x address shows up here.",
  cantConnect: "Device can't connect?",
  incoming: "Incoming",
  clearFinished: "Clear finished",
  nothingIncoming: "Nothing incoming yet.",
  savingTo: "Saving to",
  openFolder: "Open folder",
  connectAnother: "Connect another device",
  connectAnotherHint: "QR code and addresses",
  scanHint: "Scan with the phone camera",
  qrAlt: "QR code for {url}",
  qrButton: "QR",
  qrAria: "Show QR for {url}",
  copy: "Copy",
  copied: "Copied",
  copyAria: "Copy {url}",
  helpSameNetwork:
    "Keep both devices on the same Wi-Fi, or plug the iPhone in with Personal Hotspot on.",
  helpPrivate:
    "In Windows, mark that network as Private (Settings → Network & internet → your network → Private network).",
  helpFirewall:
    "Allow Zarpa through the firewall: Windows Security → Firewall & network protection → Allow an app through firewall → tick Zarpa for Private networks.",
  helpAddress: "On the phone, type the address exactly, including :{port}.",
  gotIt: "Got it",

  // History
  historyTitle: "History",
  historyClear: "Clear history",
  historyEmpty: "No files received yet.",
  historyConfirmTitle: "Clear history?",
  historyConfirmBody: "The list is emptied. The files stay on disk.",
  historyConfirm: "Clear",

  // Settings
  settingsTitle: "Settings",
  settingsFolder: "Save received files to",
  settingsFolderHint: "New uploads go here. Files already saved stay put.",
  settingsChangeFolder: "Change folder",
  settingsPort: "Port",
  settingsPortHint: "Phones open http://<this PC>:<port>. Change it if 8000 is taken.",
  settingsPortInvalid: "Use a port from 1024 to 65535.",
  settingsRestartNote: "Saving restarts the receiver.",
  settingsSave: "Save",
  settingsSaving: "Saving…",
  settingsLanguage: "Language",
  settingsLanguageHint: "Applies right away.",
  languageSystem: "System",

  // Errors (see errors.ts)
  errorPortRange: "Use a port from 1024 to 65535.",
  errorRelativeFolder: "Choose a full folder path.",
  errorPortBusy: "Port {port} is not available ({detail}).",
  errorFolder: "Cannot create {path} ({detail}).",
  errorOther: "Something went wrong ({detail}).",
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

export const es: Messages = {
  navAria: "Pantallas",
  navReceive: "Recibir",
  navHistory: "Historial",
  navSettings: "Ajustes",
  navDesign: "Diseño",
  toastReceived: "Recibido {name}",
  toastSettingsSaved: "Ajustes guardados",
  toastReceiverRestarted: "El receptor se reinició.",
  close: "Cerrar",
  dismiss: "Descartar",
  cancel: "Cancelar",
  show: "Mostrar",
  showInFolder: "Mostrar {name} en la carpeta",

  receiveReady: "Listo para recibir archivos",
  receiveNotReceiving: "No está recibiendo",
  receiveOpenOn: "En el teléfono u otro PC, abre:",
  kindIphoneUsb: "iPhone · cable USB",
  kindNetwork: "Wi-Fi / red",
  noNetwork:
    "No hay red. Conéctate a una Wi-Fi o un cable, o activa el punto de acceso del iPhone.",
  iphoneHint:
    "iPhone por cable: activa Compartir Internet y conéctalo. Su dirección 172.20.10.x aparece aquí.",
  cantConnect: "¿El dispositivo no se conecta?",
  incoming: "Entrantes",
  clearFinished: "Quitar terminados",
  nothingIncoming: "Todavía no llega nada.",
  savingTo: "Se guarda en",
  openFolder: "Abrir carpeta",
  connectAnother: "Conectar otro dispositivo",
  connectAnotherHint: "Código QR y direcciones",
  scanHint: "Escanéalo con la cámara del teléfono",
  qrAlt: "Código QR de {url}",
  qrButton: "QR",
  qrAria: "Mostrar el QR de {url}",
  copy: "Copiar",
  copied: "Copiado",
  copyAria: "Copiar {url}",
  helpSameNetwork:
    "Mantén ambos dispositivos en la misma Wi-Fi, o conecta el iPhone por cable con Compartir Internet activado.",
  helpPrivate:
    "En Windows, marca esa red como Privada (Configuración → Red e Internet → tu red → Red privada).",
  helpFirewall:
    "Permite Zarpa en el firewall: Seguridad de Windows → Firewall y protección de red → Permitir una aplicación a través del firewall → marca Zarpa en Redes privadas.",
  helpAddress: "En el teléfono, escribe la dirección exacta, incluido :{port}.",
  gotIt: "Entendido",

  historyTitle: "Historial",
  historyClear: "Borrar historial",
  historyEmpty: "Todavía no has recibido archivos.",
  historyConfirmTitle: "¿Borrar el historial?",
  historyConfirmBody: "Se vacía la lista. Los archivos siguen en el disco.",
  historyConfirm: "Borrar",

  settingsTitle: "Ajustes",
  settingsFolder: "Guardar los archivos recibidos en",
  settingsFolderHint: "Lo nuevo llega aquí. Lo ya guardado no se mueve.",
  settingsChangeFolder: "Cambiar carpeta",
  settingsPort: "Puerto",
  settingsPortHint:
    "Los teléfonos abren http://<este PC>:<puerto>. Cámbialo si el 8000 está ocupado.",
  settingsPortInvalid: "Usa un puerto entre 1024 y 65535.",
  settingsRestartNote: "Guardar reinicia el receptor.",
  settingsSave: "Guardar",
  settingsSaving: "Guardando…",
  settingsLanguage: "Idioma",
  settingsLanguageHint: "Se aplica al momento.",
  languageSystem: "Sistema",

  errorPortRange: "Usa un puerto entre 1024 y 65535.",
  errorRelativeFolder: "Elige una ruta de carpeta completa.",
  errorPortBusy: "El puerto {port} no está disponible ({detail}).",
  errorFolder: "No se puede crear {path} ({detail}).",
  errorOther: "Algo salió mal ({detail}).",
};
