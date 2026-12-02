# Descubri: cola local y futura sincronizacion

## Implementacion local

- IndexedDB (`cinerian-discovery-cache`, version 1) guarda hasta 10 IDs TMDB y tipos de contenido por usuario y firma de filtros. No guarda imagenes, URLs, tokens ni datos sociales.
- La cola vence a los 30 minutos. Es regenerable: si falta, se corrompe, vence o Safari la elimina, se usa el recomendador existente.
- El progreso del recorrido sigue en su almacenamiento actual; la cola no lo sustituye. Al restaurar, se prioriza exclusivamente el titulo actual del progreso.
- Antes de mostrar un candidato guardado se recuperan las reacciones actuales y se verifica de nuevo su disponibilidad en TMDB y todos los filtros. El ranking y las senales sociales solo se muestran cuando llegan resultados frescos autorizados.
- Una reaccion elimina selectivamente el ID de la cola. Las escrituras en vuelo no pueden reintroducirlo durante la misma sesion. Cambiar usuario o filtros cambia la clave; al cerrar sesion se borran las colas de ese usuario.
- La disponibilidad se deduplica solo en memoria durante la sesion. No se usa una copia persistente de plataformas para decidir si un titulo sigue siendo elegible: esto evita mostrar disponibilidad obsoleta. IndexedDB es el almacenamiento principal de la cola; una cache persistente de catalogo publico requeriria una politica de frescura y revalidacion demostrablemente segura antes de intervenir en la ruta critica.
- El umbral de reposicion es cinco titulos y solo se repone con Descubri visible. La cola se actualiza conforme llegan resultados verificados; no requiere tareas en segundo plano con la aplicacion cerrada.

IndexedDB ofrece operaciones asincronas y transacciones sin incorporar dependencias. La cuota y la retencion dependen del navegador; Safari puede desalojar datos aun antes del vencimiento. SQLite WASM no aporta una ventaja medida para una cola pequena y agregaria peso al arranque, por lo que se descarta por ahora.

## Segunda etapa posible: sincronizacion entre dispositivos (no implementada)

Una tabla futura podria tener `(user_id, filter_signature, position, media_type, tmdb_id, prepared_at, version)` con RLS de propietario para SELECT/INSERT/DELETE, sin lectura de terceros y sin `service_role` en el cliente. Solo sincronizaria IDs, orden y version; nunca datos sociales ni una disponibilidad que el cliente tome como autorizacion. Cada dispositivo revalidaria reacciones, filtros y plataformas antes de mostrar. Un conflicto se resolveria por version de progreso y timestamp del servidor, con fusion idempotente de IDs no visitados; el borrado de cuenta eliminaria las filas mediante una politica de cascada verificada. Es necesario medir primero volumen de escrituras, cuota y beneficio real entre dispositivos. Ninguna tabla ni solicitud remota fue creada para la cola actual.
