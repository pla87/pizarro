// Canal en vivo del tablero (api/projects/[id]/events) y aviso de tarea abierta (api/tasks/[id]/viewers) contra
// PostgreSQL real: una pestaña que se cierra mientras se abre el canal no deja nada registrado (ni persona fantasma ni
// hueco de canal ocupado), y cerrar el diálogo quita a la persona por los dos caminos (canal y aviso con caducidad).
// También las tarjetas sueltas (api/projects/[id]/board-tasks): solo las activas del proyecto, con su acceso, y qué
// tarjetas anuncia el canal por cada acción.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, test } from "node:test";
import { assignedDone, db, expectOk, inRequest, loginAs, logout, makeProject, makeTask, makeUser } from "./helpers";
import { GET as eventsRoute } from "../../src/app/api/projects/[projectId]/events/route";
import { GET as boardTasksRoute } from "../../src/app/api/projects/[projectId]/board-tasks/route";
import { DELETE as viewersDelete, GET as viewersGet } from "../../src/app/api/tasks/[taskId]/viewers/route";
import { markNotificationRead } from "../../src/actions/notifications";
import { addComment, duplicateTask, moveTask, moveTasks, updateTask } from "../../src/actions/tasks";
import { LIVE_PATCH_MAX } from "../../src/components/board/livePatch";
import { accessStreamCount, MAX_STREAMS_PER_USER, openStreamCount, subscribeProject } from "../../src/lib/realtime";
import { revokeProject, revokeUser } from "../../src/lib/revoke";
import { GET as accessEventsRoute } from "../../src/app/api/access-events/route";
import { removeProjectMember } from "../../src/actions/projects";
import { activeUsers, presenceSnapshot, taskViewersExcept } from "../../src/lib/presence";
import { destroySession } from "../../src/lib/session";
import { runAction } from "../../src/lib/action";
import { AppError } from "../../src/lib/errors";
import { noteProject } from "../../src/lib/action-context";

const events = (projectId: string, signal: AbortSignal) =>
  eventsRoute(new Request(`http://localhost/api/projects/${projectId}/events`, { signal }), { params: Promise.resolve({ projectId }) });

describe("canal en vivo: cortado mientras se abre", () => {
  test("ya cortado al llegar: respuesta vacía y nada registrado", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const ac = new AbortController();
    ac.abort();
    const res = await events(f.project.id, ac.signal);
    assert.equal(res.status, 204);
    assert.equal(openStreamCount(user.id), 0, "sin hueco de canal ocupado");
    assert.deepEqual(presenceSnapshot(f.project.id).users, [], "sin persona fantasma en «Quién está»");
  });

  test("cortado mientras se comprueban la sesión y el proyecto: tampoco queda nada", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const ac = new AbortController();
    const pending = events(f.project.id, ac.signal);
    ac.abort();
    const res = await pending;
    await res.body?.cancel().catch(() => {});
    assert.equal(openStreamCount(user.id), 0);
    assert.deepEqual(presenceSnapshot(f.project.id).users, []);
  });

  test("abierto con normalidad: cuenta mientras dura y al cortarse se suelta", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const ac = new AbortController();
    const res = await events(f.project.id, ac.signal);
    assert.equal(res.status, 200);
    assert.equal(openStreamCount(user.id), 1);
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /retry: 3000/);
    ac.abort();
    assert.equal(openStreamCount(user.id), 0);
    await reader.cancel().catch(() => {});
  });
});

describe("canal en vivo: avisos sin leer", () => {
  test("un aviso que llega fuera de una acción (una asignación, pasados sus segundos) manda el número de sin leer", async () => {
    const [ana, me] = [await makeUser(), await makeUser()];
    const f = await makeProject({ members: [ana, me] });
    const task = await makeTask(f);
    await loginAs(ana);
    const ac = new AbortController();
    const reader = (await events(f.project.id, ac.signal)).body!.getReader();
    let text = "";
    const until = async (re: RegExp) => {
      while (!re.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await loginAs(me);
    expectOk(await updateTask(task.id, { assigneeId: ana.id }));
    await until(/event: change/);
    assert.doesNotMatch(text, /"count":1/, "aún no: espera sus segundos");
    await assignedDone();
    await until(/event: unread\ndata: \{"count":1\}\n/);
    ac.abort();
    await reader.cancel().catch(() => {});
  });
});

describe("tarea abierta: cerrar el diálogo", () => {
  test("con ?stream= de un canal que el servidor no conoce, el DELETE también quita el aviso con caducidad", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const f = await makeProject({ members: [user, other] });
    const task = await makeTask(f);
    const ctx = { params: Promise.resolve({ taskId: task.id }) };
    const url = `http://localhost/api/tasks/${task.id}/viewers?stream=${randomUUID()}&open=m1`;
    await loginAs(user);
    const res = await viewersGet(new Request(url), ctx);
    assert.equal((await res.json()).live, false, "canal desconocido: aviso con caducidad");
    assert.deepEqual(taskViewersExcept(task.id, f.project.id, other.id).map((p) => p.id), [user.id]);
    const del = await viewersDelete(new Request(url, { method: "DELETE", headers: { origin: "http://localhost", host: "localhost" } }), ctx);
    assert.equal(del.status, 204);
    assert.deepEqual(taskViewersExcept(task.id, f.project.id, other.id), [], "deja de tenerla abierta al momento, no a los 150 s");
  });
});

describe("tarea abierta: ?stream= sin ?open= (pestañas de antes de la v1.60) ya no se admite", () => {
  test("GET y DELETE con canal pero sin montaje, o con alguno mal formado: 400 y nada anotado", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const f = await makeProject({ members: [user, other] });
    const task = await makeTask(f);
    const ctx = { params: Promise.resolve({ taskId: task.id }) };
    await loginAs(user);
    const base = `http://localhost/api/tasks/${task.id}/viewers`;
    for (const query of [`?stream=${randomUUID()}`, `?stream=${randomUUID()}&open=`, `?stream=${randomUUID()}&open=a-b`, "?stream=x&open=m1"]) {
      assert.equal((await viewersGet(new Request(`${base}${query}`), ctx)).status, 400, query);
      const del = await viewersDelete(new Request(`${base}${query}`, { method: "DELETE", headers: { origin: "http://localhost", host: "localhost" } }), ctx);
      assert.equal(del.status, 400, query);
    }
    assert.deepEqual(taskViewersExcept(task.id, f.project.id, other.id), [], "ni aviso con caducidad ni tarea retenida");
    // Sin canal (sondeo de respaldo), sin parámetros: sigue valiendo.
    const res = await viewersGet(new Request(base), ctx);
    assert.equal((await res.json()).live, false);
    assert.deepEqual(taskViewersExcept(task.id, f.project.id, other.id).map((p) => p.id), [user.id]);
  });
});

describe("canal en vivo: tope por persona", () => {
  test("al pasar del máximo se dice por el canal (evento «busy», reintento al minuto) y no se ocupa otro; al cerrar uno, vuelve", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const open = Array.from({ length: MAX_STREAMS_PER_USER }, () => new AbortController());
    for (const ac of open) await events(f.project.id, ac.signal);
    const res = await events(f.project.id, new AbortController().signal);
    // Con un código de error, EventSource no sabe por qué: volvía a probar cada 5 s sin poder decir nada.
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/event-stream/);
    const text = await res.text();
    assert.match(text, /^event: busy$/m);
    assert.match(text, /^retry: 60000$/m);
    assert.equal(openStreamCount(user.id), MAX_STREAMS_PER_USER);
    open[0]!.abort();
    const again = new AbortController();
    const body = (await events(f.project.id, again.signal)).body!.getReader();
    assert.doesNotMatch(new TextDecoder().decode((await body.read()).value), /busy/);
    again.abort();
    for (const ac of open) ac.abort();
    assert.equal(openStreamCount(user.id), 0);
  });
});

describe("tarea abierta: tope de ritmo", () => {
  test("el aviso admite 120 por minuto y persona; después, 429", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    const task = await makeTask(f);
    const ctx = { params: Promise.resolve({ taskId: task.id }) };
    await loginAs(user);
    for (let i = 0; i < 120; i++) assert.equal((await viewersGet(new Request(`http://localhost/api/tasks/${task.id}/viewers?stream=${randomUUID()}&open=m${i}`), ctx)).status, 200);
    assert.equal((await viewersGet(new Request(`http://localhost/api/tasks/${task.id}/viewers`), ctx)).status, 429);
  });
});

describe("cerrar sesión", () => {
  test("quien cierra sesión con el tablero abierto deja de salir en «Quién está» al momento", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const ac = new AbortController();
    const res = await events(f.project.id, ac.signal);
    assert.deepEqual(activeUsers(f.project.id).map((u) => u.id), [user.id]);
    await inRequest(() => destroySession());
    assert.equal(openStreamCount(user.id), 0, "su canal se corta");
    assert.deepEqual(activeUsers(f.project.id), [], "y no sigue 5 minutos entre los activos");
    await res.body?.cancel().catch(() => {});
  });
});

describe("tarjetas sueltas (refresco en vivo sin recargar el tablero)", () => {
  const boardTasks = (projectId: string, ids: string[]) =>
    boardTasksRoute(new Request(`http://localhost/api/projects/${projectId}/board-tasks?ids=${ids.join(",")}`), { params: Promise.resolve({ projectId }) });

  test("solo las activas de ESE proyecto: ni archivadas, ni de otro proyecto, ni inexistentes; sin acceso, 404", async () => {
    const user = await makeUser();
    const outsider = await makeUser();
    const f = await makeProject({ members: [user] });
    const other = await makeProject({ members: [user] });
    const active = await makeTask(f, { title: "Activa" });
    const archived = await makeTask(f, { title: "Archivada", position: 2000 });
    await db.task.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const foreign = await makeTask(other, { title: "De otro proyecto" });
    await loginAs(user);
    const res = await boardTasks(f.project.id, [active.id, archived.id, foreign.id, "no_existe"]);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    const body = (await res.json()) as { boot: string; tasks: { id: string; title: string; columnId: string }[] };
    assert.deepEqual(body.tasks.map((t) => t.title), ["Activa"]);
    assert.equal(body.tasks[0]!.columnId, f.columns.todo);
    assert.equal(typeof body.boot, "string");
    // Desde el otro proyecto tampoco sale la tarea de este.
    const cross = (await (await boardTasks(other.project.id, [active.id, foreign.id])).json()) as { tasks: { id: string }[] };
    assert.deepEqual(cross.tasks.map((t) => t.id), [foreign.id]);
    await loginAs(outsider);
    assert.equal((await boardTasks(f.project.id, [active.id])).status, 404, "quien no ve el proyecto no recibe nada");
  });

  test("sin ids, con un id mal formado o con más de LIVE_PATCH_MAX: 400; sin sesión: 401", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    assert.equal((await boardTasks(f.project.id, [])).status, 400);
    assert.equal((await boardTasks(f.project.id, ["a%00b"])).status, 400);
    assert.equal((await boardTasks(f.project.id, Array.from({ length: LIVE_PATCH_MAX + 1 }, (_, i) => `t${i}`))).status, 400);
    logout();
    assert.equal((await boardTasks(f.project.id, ["t1"])).status, 401);
  });

  test("el aviso del canal lleva todas las tarjetas que tocó la acción (también en bloque, la copia y la siguiente aparición)", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    const a = await makeTask(f, { title: "A", position: 1000 });
    const b = await makeTask(f, { title: "B", position: 2000 });
    const daily = await makeTask(f, { title: "Diaria", position: 3000, recurrence: "DAILY" });
    await loginAs(user);
    const seen: { action: string; taskIds?: string[]; full?: boolean }[] = [];
    const stop = subscribeProject(f.project.id, (c) => seen.push(c));
    try {
      expectOk(await moveTasks([a.id, b.id], f.columns.doing));
      expectOk(await updateTask(a.id, { title: "A2" }));
      const copy = expectOk(await duplicateTask(b.id));
      const moved = expectOk(await moveTask(daily.id, f.columns.done, null, null));
      assert.equal(moved.spawned.length, 1);
      assert.deepEqual(seen.map((c) => c.action), ["tasks.moveTasks", "tasks.updateTask", "tasks.duplicateTask", "tasks.moveTask"]);
      assert.deepEqual(new Set(seen[0]!.taskIds), new Set([a.id, b.id]));
      assert.deepEqual(seen[1]!.taskIds, [a.id]);
      assert.deepEqual(new Set(seen[2]!.taskIds), new Set([b.id, copy.id]));
      assert.deepEqual(new Set(seen[3]!.taskIds), new Set([daily.id, moved.spawned[0]!.id]));
      assert.ok(seen.every((c) => !c.full), "sin renumerar ni crear etiquetas: solo esas tarjetas");
    } finally {
      stop();
    }
  });
});

describe("acción que falla con error inesperado después de escribir", () => {
  test("un choque (interbloqueo o fila que falta) también puede llegar con el cambio guardado: aviso full", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const seen: { action: string; full?: boolean }[] = [];
    const stop = subscribeProject(f.project.id, (c) => seen.push(c));
    try {
      for (const code of ["P2034", "P2002", "P2025"]) {
        const res = await runAction({ name: "tasks.moveTask" }, async () => {
          noteProject(f.project.id);
          throw Object.assign(new Error("choque"), { code });
        });
        assert.ok(!res.ok && /Los datos han cambiado/.test(res.error));
      }
      assert.deepEqual(seen.map((c) => [c.action, c.full]), Array.from({ length: 3 }, () => ["tasks.moveTask", true]));
    } finally {
      stop();
    }
  });

  test("las demás pestañas reciben un aviso full; un error de validación o de permisos no lo manda", async () => {
    const user = await makeUser();
    const f = await makeProject({ members: [user] });
    await loginAs(user);
    const seen: { action: string; full?: boolean }[] = [];
    const stop = subscribeProject(f.project.id, (c) => seen.push(c));
    try {
      const boom = await runAction({ name: "tasks.updateTask" }, async () => {
        noteProject(f.project.id);
        throw new Error("fallo posterior a la transacción");
      });
      assert.ok(!boom.ok && /Error inesperado/.test(boom.error));
      assert.deepEqual(seen.map((c) => [c.action, c.full]), [["tasks.updateTask", true]]);
      const refused = await runAction({ name: "tasks.updateTask" }, async () => {
        noteProject(f.project.id);
        throw new AppError("No tienes permiso.", 403);
      });
      assert.ok(!refused.ok);
      assert.equal(seen.length, 1, "un error esperado no avisa");
    } finally {
      stop();
    }
  });
});

describe("canal de acceso de las demás páginas (api/access-events)", () => {
  /** Lee los avisos «projects» que llegan por el canal. */
  const listen = async () => {
    const ac = new AbortController();
    const res = await accessEventsRoute(new Request("http://localhost/api/access-events", { signal: ac.signal }));
    const reader = res.body!.getReader();
    let text = "";
    const unread = () => [...text.matchAll(/event: unread\ndata: (.+)\n\n/g)].map((m) => (JSON.parse(m[1]!) as { count: number }).count);
    const lists = () => [...text.matchAll(/event: projects\ndata: (.+)\n\n/g)].map((m) => (JSON.parse(m[1]!) as { ids: string[] }).ids);
    return {
      lists,
      /** Espera a que el último número de avisos sin leer sea `n`. */
      untilUnread: async (n: number) => {
        while (unread().at(-1) !== n) {
          const r = await reader.read();
          if (r.done) return null;
          text += new TextDecoder().decode(r.value);
        }
        return n;
      },
      /** Espera a que haya `n` avisos (o a que se cierre el canal: null). */
      until: async (n: number) => {
        while (lists().length < n) {
          const r = await reader.read();
          if (r.done) return null;
          text += new TextDecoder().decode(r.value);
        }
        return lists()[n - 1]!;
      },
      stop: async () => { ac.abort(); await reader.cancel().catch(() => {}); },
    };
  };

  test("dice los proyectos visibles al abrirse y otra vez al perder uno; no cuenta como tablero abierto", async () => {
    const [me, ana] = [await makeUser(), await makeUser()];
    const of = (members: { id: string }[]) => makeProject({ visibility: "PRIVATE", owner: ana, members });
    const [a, b, other] = [await of([me, ana]), await of([me, ana]), await of([ana, await makeUser()])];
    await loginAs(me);
    const live = await listen();
    assert.deepEqual((await live.until(1))!.sort(), [a.project.id, b.project.id].sort());
    assert.deepEqual([openStreamCount(me.id), presenceSnapshot(a.project.id).users], [0, []], "ni ocupa un canal del tablero ni sale en «Quién está»");
    assert.equal(accessStreamCount(me.id), 1);
    await loginAs(ana);
    // Lo que no es suyo no dice nada; al salir del suyo, la lista sin él.
    expectOk(await removeProjectMember(other.project.id, ana.id));
    expectOk(await removeProjectMember(b.project.id, me.id));
    assert.deepEqual(await live.until(2), [a.project.id]);
    await db.project.delete({ where: { id: a.project.id } });
    revokeProject(a.project.id);
    assert.deepEqual(await live.until(3), []);
    await live.stop();
    assert.equal(accessStreamCount(me.id), 0);
  });

  test("el número de avisos sin leer: al abrirse, con una mención y al leerlo desde otro sitio", { timeout: 10_000 }, async () => {
    const [me, ana] = [await makeUser({ name: "Mar Avisos" }), await makeUser()];
    const f = await makeProject({ members: [me, ana] });
    const task = await makeTask(f);
    await loginAs(me);
    const live = await listen();
    assert.equal(await live.untilUnread(0), 0);
    await loginAs(ana);
    await inRequest(async () => expectOk(await addComment(task.id, `Mira esto @[Mar Avisos](user:${me.id})`)));
    assert.equal(await live.untilUnread(1), 1);
    await loginAs(me);
    const [notice] = await db.notification.findMany({ where: { userId: me.id } });
    expectOk(await markNotificationRead(notice!.id));
    assert.equal(await live.untilUnread(0), 0);
    await live.stop();
  });

  test("al quitarle las sesiones se corta; sin sesión, 401; con demasiados, «busy» y no se registra", async () => {
    const me = await makeUser();
    await loginAs(me);
    const live = await listen();
    await live.until(1);
    revokeUser(me.id);
    assert.equal(await live.until(2), null, "cerrado");
    assert.equal(accessStreamCount(me.id), 0);
    const open = await Promise.all(Array.from({ length: MAX_STREAMS_PER_USER }, listen));
    const extra = await accessEventsRoute(new Request("http://localhost/api/access-events"));
    assert.match(await extra.text(), /^retry: 60000\nevent: busy/);
    assert.equal(accessStreamCount(me.id), MAX_STREAMS_PER_USER);
    await Promise.all(open.map((x) => x.stop()));
    logout();
    assert.equal((await accessEventsRoute(new Request("http://localhost/api/access-events"))).status, 401);
  });
});

test("asignar una tarea no deja a quien la asigna como «?» en «Quién está»", async () => {
  const [ana, luis] = [await makeUser({ name: "Ana Presente" }), await makeUser()];
  const f = await makeProject({ members: [ana, luis] });
  const task = await makeTask(f);
  await loginAs(ana);
  expectOk(await inRequest(() => updateTask(task.id, { assigneeId: luis.id })));
  await assignedDone();
  assert.deepEqual(activeUsers(f.project.id).map((u) => u.name), ["Ana Presente"]);
});
