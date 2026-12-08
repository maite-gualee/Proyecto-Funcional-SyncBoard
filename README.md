<div align="center">

# 🎨 SyncBoard v2.0
### Pizarra Colaborativa en Tiempo Real · Programación Funcional

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![RxJS](https://img.shields.io/badge/RxJS-7.8-B7178C?style=for-the-badge&logo=reactivex&logoColor=white)](https://rxjs.dev/)
[![WebSockets](https://img.shields.io/badge/WebSockets-ws-010101?style=for-the-badge&logo=socketdotio&logoColor=white)](https://github.com/websockets/ws)
[![Vitest](https://img.shields.io/badge/Vitest-Passing-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)](https://vitest.dev/)

**SyncBoard** es una aplicación web colaborativa de baja latencia diseñada bajo el patrón arquitectónico **Functional Core, Imperative Shell (FCIS)**. Permite a múltiples usuarios dibujar, organizar notas adhesivas y colaborar simultáneamente en salas aisladas con resolución determinista de conflictos.

</div>

---

## ✨ Características Principales

* **🏛️ Núcleo Funcional Puro e Inmutable (`src/core/boardCore.js`):** Todas las transiciones del tablero se ejecutan mediante funciones puras (`applyOperation`) sobre objetos congelados (`Object.freeze`), garantizando trazabilidad total y cero efectos secundarios.
* **⚡ Pipeline Reactivo con RxJS (`src/shell/reactivePipeline.js`):** Orquestación declarativa de flujos de eventos (`JOIN_ROOM`, `CURSOR_MOVE`, `ADD_NOTE`, `ADD_STROKE`, `MOVE_ELEMENT`, `DELETE_ELEMENT`, `CLEAR_STROKES`, `CLEAR_BOARD`) con métricas de operaciones en tiempo real.
* **⚔️ Resolución Determinista de Conflictos (LWW):** Implementación de *Last-Write-Wins* basada en versiones y marcas de tiempo autoritativas del servidor cuando dos usuarios modifican el mismo elemento de forma concurrente.
* **🧰 Herramientas Completas de Pizarra:**
  * **Mover y Editar:** Arrastra notas en tiempo real y haz **doble clic** sobre cualquier nota para editar su contenido.
  * **Dibujo a Mano Alzada:** Trazos suaves sincronizados al instante con el color elegido por cada participante.
  * **Gestión Granular de Limpieza:** Botones dedicados para **Borrar Nota** seleccionada, **Borrar Trazos** a lápiz sin afectar las notas, o **Borrar Todo** el lienzo.
  * **Cambio de Sala y Resiliencia:** Salida limpia hacia la pantalla de inicio (**Cambiar de Sala**) y simulación de caída de red (**Simular Corte**) con reconexión automática.

---

## 🏗️ Arquitectura del Proyecto

```text
Proyecto-Funcional-SyncBoard/
├── src/
│   ├── core/
│   │   └── boardCore.js          # Núcleo funcional puro (estado inmutable + LWW)
│   └── shell/
│       ├── reactivePipeline.js   # Flujos reactivos con RxJS y gestión de salas
│       └── server.js             # Capa imperativa HTTP (Express) y WebSockets (ws)
├── public/
│   ├── index.html                # Pantalla de acceso por sala y espacio de trabajo
│   ├── styles.css                # Interfaz moderna Dark Glassmorphism
│   └── app.js                    # Cliente interactivo Canvas + WebSockets + ACKs
├── tests/
│   └── boardCore.test.js         # Pruebas unitarias automatizadas con Vitest
└── package.json
