# Inbox: idempotencia por conversación y remitente

La migración definitiva es [inbox_reply_idempotency.sql](../supabase/inbox_reply_idempotency.sql). Sustituye el SQL rechazado que concedía `INSERT(id)`. **No fue aplicada en producción.**

## Contrato

- PostgreSQL sigue asignando el ID de cada respuesta. El cliente manda una clave distinta y mantiene la misma clave y el mismo texto hasta confirmar ese intento.
- La RPC deriva el remitente desde `auth.uid()`, exige que coincida con la sesión esperada por el cliente y obtiene el destinatario del hilo autorizado. No admite un ID de respuesta ni un destinatario provisto por el cliente.
- La función usa privilegios de su propietario para transaccionar sobre el registro privado. Antes de consultar ese registro verifica identidad y pertenencia al hilo. Tiene `search_path` vacío y solo concede ejecución a `authenticated` entre los roles de API.
- El registro no guarda el texto: guarda su huella, la clave y el ID generado. Su clave primaria es `(message_id, sender_id, request_key)`. Reserva y envío se confirman juntos. Una clave ya usada con otro texto no se procesa. Se conserva el comprobante si se borra una respuesta; la eliminación de la conversación sí lo borra en cascada.
- Si la RPC falta, está suspendida o falla, el frontend nuevo conserva el borrador y no intenta un `INSERT` directo. La edición se bloquea mientras se resuelve ese intento. El comprobante se mantiene en la base; el borrador y la clave activa del cliente quedan en memoria, no se escriben en almacenamiento persistente.

## Evidencia

PostgreSQL Supabase **17.6** en un contenedor dedicado sin red, con usuarios y conversaciones sintéticos y con las políticas y concesiones de Inbox reconstruidas del esquema inspeccionado. No se usaron datos ni credenciales de producción.

| Comprobación | Resultado |
| --- | --- |
| Permisos y repetición | Tres aplicaciones; las primeras dos conservaron idénticas las huellas de políticas, concesiones y datos preexistentes. Sigue denegado insertar `id`; el registro privado no es legible por el cliente. |
| Envío, confirmación perdida y reintento | Primer envío creó un ID del servidor; el reintento devolvió ese ID sin otra fila. La misma clave con texto distinto fue rechazada. |
| Concurrencia | Dos sesiones PostgreSQL solapadas; se observó espera de bloqueo. Ambas devolvieron el mismo ID; una indicó inserción y la otra reintento. Una fila. |
| Alcance y privacidad | La misma clave funcionó en otro hilo, con otro remitente y con un UUID que coincidía con el ID de una respuesta preexistente. Hilo ajeno con clave conocida o libre: misma denegación `42501`. La lectura directa devolvió cero filas. Suplantación, sesión ausente y rol anónimo: denegados. |
| Borrado | Reintentar después de eliminar la respuesta devolvió el estado eliminado; no se recreó una fila. |
| Compatibilidad y reversión | El formato del frontend publicado, sin ID ni clave propia, funcionó con la migración y con la RPC deshabilitada. Se suspendió la RPC después de confirmar un envío: el reintento falló sin cambios. Al reaplicar el SQL, recuperó el comprobante anterior sin duplicar. |
| Integración del cliente | D04 en Chromium y WebKit headless, con red interceptada: fallo, pérdida de confirmación, reintento exitoso, suspensión temporal y ausencia de envío antiguo. Se volvió a comprobar la protección de composición IME. |
| API real aislada | PostgREST 16.6 por loopback y JWT sintético. Nuevo envío y reintento: HTTP 200 y mismo ID. Hilo ajeno: mismo HTTP 403 con ambas claves; anónimo: 401. Cliente anterior: 201 incluso con la RPC suspendida. ID explícito: 403. Reactivar recuperó el comprobante. |

Las pruebas usaron roles efectivos. Para HTTP, el contenedor replicó la lectura de JWT de `auth.uid()` verificada en Cinerian vía MCP; su imagen local de base solo leía el parámetro JWT antiguo. No se probó la pasarela productiva, una PWA real ni entregas OneSignal. En caso de perderse la respuesta del primer envío, el reintento no dispara un segundo push; no garantiza recuperar el push que nunca se encoló. La idempotencia por clave no deduplica dos envíos deliberados con claves distintas ni agrega esa garantía a clientes antiguos.

En el repositorio pasaron siete comprobaciones focalizadas del runner D04 (incluidas las agrupaciones por motor), una de IME, TypeScript, el build y `git diff --check`. No se volvió a ejecutar la suite completa anterior.

## Orden recomendado

1. **Preflight, solo lectura.** Verificar el proyecto Cinerian, RLS y concesiones actuales, y que `authenticated` sigue sin `INSERT(id)` en las respuestas. Si aparece un permiso inesperado, detener el cambio.
2. **Con autorización específica**, aplicar solo la migración definitiva. Confirmar por metadatos que la RPC está publicada para `authenticated`, vedada a `anon`, que el registro privado no tiene acceso de cliente, y que los permisos anteriores no cambiaron. La ruta RPC ya se verificó en PostgREST aislado.
3. Publicar el frontend nuevo recién después del SQL. El frontend publicado anteriormente sigue usando el envío sin clave; las pestañas y PWA con versiones distintas pueden convivir. No cambiar el SQL durante el lanzamiento ni crear mensajes sintéticos en producción.

## Reversión

- **Preferida:** revertir solo el frontend y conservar RPC y comprobantes; las sesiones que todavía usan el cliente más nuevo pueden terminar su intento con la clave original.
- **Si hay que suspender la RPC:** revocar únicamente el permiso de ejecución y pedir recarga del esquema. El nuevo cliente deja el envío sin confirmar y no cambia a la ruta antigua. El cliente anterior conserva sus permisos. No eliminar la función, el esquema ni los comprobantes durante la coexistencia.

```sql
begin;
revoke execute on function public.send_recommendation_reply_once(uuid, uuid, uuid, text)
  from authenticated;
notify pgrst, 'reload schema';
commit;
```

Para reactivar, reaplicar la migración definitiva o restaurar solo `EXECUTE`. No limpiar comprobantes pendientes: un cliente que conserve su clave original los necesita para reconciliar. Si se recarga y se pierde el borrador en memoria, comprobar el hilo antes de escribir un envío nuevo.
