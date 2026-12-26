# Input Translate

Extensión de Chromium (Chrome, Edge, Brave) que traduce el texto de cualquier campo de una página web sin salir de él.

## Uso

1. Escribe en un campo de texto; aparecerá un icono azul junto al campo.
2. Pulsa el icono para traducir y reemplazar el texto.
3. Usa **Deshacer** en el aviso inferior para recuperar el original.
4. `Mayús + clic` en el icono copia la traducción sin modificar el campo.
5. Atajo `Alt + Mayús + T` para traducir el campo activo.
6. Abre el popup de la extensión para elegir idiomas, activar la traducción automática o traducir el último campo usado.

## Instalación

1. Abre `chrome://extensions`.
2. Activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y selecciona esta carpeta.
4. Opcional: activa **Permitir acceso a las URL de archivo** para probar con `test.html`.

## Funcionalidad

- Detecta `input`, `textarea`, `contenteditable`, Shadow DOM e iframes.
- Traduce en segundo plano con reintentos, timeout y caché.
- Soporta textos largos, detección automática de idioma y 16 idiomas de destino.
- Compatible con React, Vue, Angular y editores `contenteditable`.
- No se ejecuta en campos de contraseña, fechas, números ni campos de solo lectura.

## Estructura

```
manifest.json    Configuración Manifest V3
background.js    Service worker y enrutado de mensajes/atajo
translator.js    Motor de traducción (fragmentos, reintentos, caché)
content.js       Detección de campos, icono y avisos
settings.js      Ajustes compartidos e idiomas
popup.html/css/js Panel de configuración
test.html        Página de pruebas
tests/           Pruebas con node --test tests/*.test.js
```

## Permisos

- `storage`: guarda la configuración en `chrome.storage.sync`.
- `activeTab`: envía la orden de traducción al campo activo.
- `translate.googleapis.com`: endpoint público de Google Translate.

## Limitaciones

- Depende del endpoint público de Google Translate (sin SLA).
- Textos de más de 20 000 caracteres se rechazan.
