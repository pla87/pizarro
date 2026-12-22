# Registro de comprobaciones: 300 vueltas

Cada fila es una comprobación que se ejecutó y dejó resultado (quién, dónde, con qué dato raro, qué debía pasar y qué pasó).
Si una sesión se corta, la siguiente sigue por el número que toque. Partida: v1.84.0. El repositorio es público: sin datos
personales, dominios reales ni claves; los fallos de seguridad graves salen solo como «seguridad, en privado».

- **Resultado:** bien, fallo o mejora. **Gravedad:** crítica (se pierden datos o dinero sin remedio), alta (deja sin servicio o hace
  perder trabajo), media (molesta y tiene salida), baja (detalle).
- **Estado:** «—» si no hay nada que hacer; «arreglado», «pendiente» o «decisión» en los demás.

## Riesgos: qué, si falla, hace perder dinero, datos o un cliente

Ordenados por daño. Por aquí se empieza.

| # | Riesgo | Qué se pierde | Bloque |
|---|---|---|---|
| R1 | La copia que se creía buena no se puede restaurar, o se restaura a medias sin avisar | Todos los datos | Copias |
| R2 | Restaurar o actualizar borra lo que había antes de saber que lo nuevo vale | Todos los datos | Copias, Instalar |
| R3 | Actualizar borra configuración o ficheros del cliente (destino externo de copias, copias manuales, ajustes propios) | Datos y servicio | Instalar |
| R4 | La actualización se corta (disco lleno, reinicio, apagado) y la app no vuelve a arrancar | Servicio, el cliente | Instalar |
| R5 | La primera instalación se atasca y el mensaje no dice qué hacer | El cliente, antes de empezar | Instalar |
| R6 | Perder o cambiar una clave deja a todos fuera o las copias ilegibles, sin aviso previo | Datos, acceso | Copias |
| R7 | Alguien ve un proyecto, un adjunto o un título que no debe (o lo sigue viendo tras quitarle el acceso) | Confianza, problema legal | Quién ve qué |
| R8 | Un enlace público revocado o caducado sigue sirviendo contenido | Confianza | Quién ve qué |
| R9 | Dos personas a la vez: una tarjeta se pierde, se duplica o vuelve lo borrado | Trabajo | Tablero, Tarjetas |
| R10 | Lo escrito en una tarea se pierde (red cortada, sesión caducada, conflicto, cierre) | Trabajo | Tarjetas |
| R11 | Deshacer revierte el trabajo de otra persona o deja datos a medias | Trabajo | Tablero, Releases |
| R12 | Un proyecto exportado no vuelve entero al importarlo, y nadie se entera | Datos | Exportar e importar |
| R13 | Un fichero manipulado al importar tumba el servidor o escribe donde no debe | Servicio | Exportar e importar |
| R14 | La release sale con tareas de menos, de más o marcada como desplegada sin estarlo | Confianza del cliente final | Releases |
| R15 | Avisos que se envían de más, a quien no toca o que cuestan dinero (WhatsApp); o que dejan de salir en silencio | Dinero, confianza | Avisos |
| R16 | Un servicio externo caído o lento bloquea la app entera | Servicio | Avisos |
| R17 | Quien compra no entiende qué paga, qué recibe o qué soporte tiene | Dinero | Compra |

## Vueltas

| Nº | Bloque | Rol y pantalla | Qué se probó | Resultado | Prueba | Gravedad | Estado |
|---|---|---|---|---|---|---|---|
