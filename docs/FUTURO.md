# Arreglos y desarrollos futuros

Lo que se ha decidido dejar para más adelante: ideas que el propietario pospuso, mejoras posibles con su coste y menores
que solo se harán si se notan. Cada punto dice qué es y, cuando se ha estudiado, por qué no se ha hecho aún y qué haría
falta. Al proponer algo nuevo en una ronda, mira antes aquí (y en `docs/handoff/HISTORIA.md`, «Decisiones por ronda»). Cuando un punto se haga, se quita
de aquí y su decisión pasa a la historia.

## Rendimiento

### Índice de búsqueda de Archivadas separado por proyecto (ronda 80)

- **Qué es:** desde la v1.82, la búsqueda en Archivadas usa un índice de títulos (`Task_title_fold_idx`) que es uno solo
  para todas las tareas archivadas de la instalación, de todos los proyectos. Para una palabra rara, PostgreSQL busca en ese
  índice las tareas que la contienen en **cualquier** proyecto y luego descarta las de otros proyectos. Separarlo por
  proyecto haría que solo mirara las del proyecto abierto.
- **Por qué no ahora:** hoy no se nota. La búsqueda mira primero las 500 archivadas más recientes del proyecto, y solo usa
  el índice si ahí no hay bastantes resultados. Con 20 proyectos y 58.000 archivadas en total, una búsqueda rara tarda unos
  15 ms. Solo ganaría algo una instalación con muchísimos proyectos grandes en la que una palabra sea rara en el proyecto
  abierto pero muy común en otros.
- **Qué haría falta (la «complejidad»):** no se nota en el uso ni en el código de la app; está en la base de datos.
  - Otra extensión de PostgreSQL, `btree_gin`, para meter el proyecto dentro del mismo índice. Viene con PostgreSQL como
    `pg_trgm`, pero algunos PostgreSQL gestionados no la ofrecen. La migración tendría que seguir funcionando sin ella (como
    ya hace con `pg_trgm`), así que habría dos formas de índice según la instalación, y las dos se tendrían que probar.
  - Un índice algo más grande en disco y algo más lento de actualizar al archivar o desarchivar.
  - Medirlo antes y después con una base grande de muchos proyectos, para comprobar que compensa.
- **Recomendación:** no hacerlo salvo que una instalación lo note (búsquedas en Archivadas de más de 100 ms).

### Otras de rendimiento

- **Tablero que recarga solo lo cambiado** (ronda 36): se notaría a partir de unas 10 personas trabajando a la vez en el
  mismo tablero.
- **Columnas terminadas con «ver más»**, o archivar solas sus tarjetas tras N días: menos tarjetas que dibujar en los
  tableros muy usados.
- **Plantillas de release** cargadas solo al abrir «Generar release».
- **Búsquedas de releases de 1 o 2 letras** sin índice (el índice de trigramas necesita 3).

## Funcionalidad

- **Deshacer el movimiento de un entregable en el calendario** guardando también su fecha esperada.
- **«Guardar de todos modos»** en el aviso de cambio simultáneo de una tarea.
- **«Esta semana» de domingo a sábado** en inglés.
- **Importar un `.pizarro.zip`** no asigna administradores del proyecto: se asignan a mano después.
- **Quitar del plan para IA** las direcciones sueltas a Pizarro que no sean de tareas del plan.

- **Un borrador por tarea** (ronda 85): hoy hay uno por proyecto; con la tarea A a medias (página cerrada), escribir en la B
  sustituye el de A.
- **Avisar al quitar o desactivar a alguien** que es la persona de una columna «Asignación a persona» o el destinatario del
  informe semanal; hoy se descubre después.
- **Importar un proyecto** cambia el destinatario del informe semanal a quien importa: decirlo en las advertencias.
- **Mayús+clic** para seleccionar un tramo de tarjetas (hoy solo Mayús+flechas).
- **Borrar un adjunto citado** en la descripción o en un comentario: avisar, o enseñar «imagen borrada».
- **Reintentar la captura pegada sin red** (hoy se avisa y hay que volver a pegarla).
- **Pegar de Word** las viñetas como lista, y un texto con sangría sin líneas en blanco de más.
- **Imagen con enlace** (`[![x](a)](url)`): el editor con barra pierde el enlace al guardar.
- **Soltar una tarjeta en la cabecera de su propia columna** no la pone la primera.
- **Foco tras archivar con Alt+A** desde el detalle: hoy cae al principio de la página; llevarlo a la tarjeta vecina.
- **Coste o zona horaria no válidos**: decir el formato esperado. **CSV de tareas**: leer coste y horas, o avisar de que no.
- **Avisos por email con un fallo pasajero** del servidor (4xx): se pierden; reintentar una vez.

## Instalación y operación

- **Copias viejas tras cambiar `BACKUP_KEY`**: marcar en la lista las que necesitan la clave anterior.
- **Almacenamiento S3 que no contesta**: no retrasar la copia local.
- **«Copia atrasada»** sale en los primeros minutos de una instalación nueva, antes de la primera copia.
- **Asistente de instalación en el idioma del navegador** desde el primer paso.

- **`INSTANCE_LOCK=0`**: una variable para desactivar el candado de instancia.
- **`socketTimeout`** propio para el servidor de correo (SMTP).
- **Registro de errores de Caddy** en la instalación con Docker Compose.
- **Código propio de «disco lleno»** en «Compartir → Pizarro».

## Límites conocidos (no se cambian)

- Volver a la v1.64 con avisos `REPORT_UNSUBSCRIBED` ya creados hace fallar la página de Avisos de quien los tenga (ver la
  regla de enums en `docs/handoff/GUARDAS.md`, «Migraciones y enums»).
