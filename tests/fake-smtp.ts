// Servidor SMTP mínimo en un puerto local, para las pruebas de envío (no envía nada fuera).
import { createServer, type Server, type Socket } from "node:net";
import { TLSSocket } from "node:tls";

export interface FakeSmtp {
  server: Server;
  port: number;
  /** Conexiones abiertas desde el arranque. */
  connections: number;
  /** Emails recibidos (asunto). */
  subjects: string[];
  /** Cabeceras de cada email recibido. */
  heads: string[];
  /** Cada email recibido entero, sin los cortes de línea de quoted-printable. */
  bodies: string[];
  sockets: Set<Socket>;
  /** Fallos programados: cada email gasta el primero (ver SmtpFault). */
  faults: SmtpFault[];
  /** Veces que se ha llegado a RCPT TO (intentos de envío). */
  attempts: number;
  /** Conexiones que han pasado a ir cifradas (STARTTLS). */
  encrypted: number;
}

/** `451`/`550`: respuesta a RCPT TO; `data451`: tras recibir el contenido; `cutBefore`: corta en RCPT TO; `cutAfter`: corta tras recibir el contenido, sin contestar. */
export type SmtpFault = "451" | "550" | "data451" | "cutBefore" | "cutAfter";

/** Servidor SMTP de pruebas: saluda, acepta cualquier remitente y destinatario y guarda el asunto de cada email. Con `tls`, ofrece STARTTLS con ese certificado. */
export async function fakeSmtp(tls?: { key: string; cert: string }): Promise<FakeSmtp> {
  const state = { connections: 0, subjects: [] as string[], heads: [] as string[], bodies: [] as string[], sockets: new Set<Socket>(), faults: [] as SmtpFault[], attempts: 0, encrypted: 0 } as FakeSmtp;
  const spend = (f: SmtpFault) => state.faults[0] === f && Boolean(state.faults.shift());
  state.server = createServer((plain) => {
    let socket: Socket = plain;
    state.connections++;
    state.sockets.add(socket);
    socket.on("close", () => state.sockets.delete(socket));
    socket.on("error", () => {});
    let buf = "";
    let inData = false;
    socket.write("220 localhost ESMTP\r\n");
    const onData = (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const body = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          state.subjects.push(/^Subject: (.*)$/m.exec(body)?.[1] ?? "");
          state.heads.push(body.split("\r\n\r\n")[0] ?? "");
          state.bodies.push(body.replace(/=\r\n/g, ""));
          if (spend("cutAfter")) return void socket.destroy();
          socket.write(spend("data451") ? "451 4.3.0 Try again\r\n" : "250 OK\r\n");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") socket.write(`250-localhost\r\n${tls && socket === plain ? "250-STARTTLS\r\n" : ""}250 8BITMIME\r\n`);
        else if (cmd === "STAR" && tls) {
          socket.write("220 Go\r\n");
          plain.off("data", onData);
          socket = new TLSSocket(plain, { isServer: true, ...tls });
          socket.on("secure", () => state.encrypted++);
          socket.on("error", () => {});
          socket.on("data", onData);
          return;
        }
        else if (cmd === "RCPT") {
          state.attempts++;
          if (spend("cutBefore")) return void socket.destroy();
          socket.write(spend("451") ? "451 4.7.1 Greylisted\r\n" : spend("550") ? "550 5.1.1 No such user\r\n" : "250 OK\r\n");
        } else if (cmd === "HELO" || cmd === "MAIL" || cmd === "RSET" || cmd === "NOOP") socket.write("250 OK\r\n");
        else if (cmd === "DATA") {
          inData = true;
          socket.write("354 Go\r\n");
        } else if (cmd === "QUIT") socket.end("221 Bye\r\n");
        else socket.write("502 ?\r\n");
      }
    };
    socket.on("data", onData);
  });
  await new Promise<void>((r) => state.server.listen(0, "127.0.0.1", () => r()));
  state.port = (state.server.address() as { port: number }).port;
  return state;
}
