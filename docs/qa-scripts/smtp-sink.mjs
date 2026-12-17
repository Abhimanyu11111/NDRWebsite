// Minimal SMTP sink: accepts every message and saves it as a .eml file. Never relays.
import net from "net";
import fs from "fs";
const dir = process.argv[2];
let n = 0;
net.createServer((sock) => {
  let data = false, buf = "", msg = "", rcpt = [], authStep = 0;
  const w = (s) => sock.write(s + "\r\n");
  w("220 sink ready");
  sock.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) {
        if (line === ".") {
          data = false;
          fs.writeFileSync(`${dir}/${String(++n).padStart(3, "0")}_${Date.now()}.eml`, `X-Rcpt: ${rcpt.join(",")}\r\n` + msg);
          msg = ""; rcpt = []; w("250 queued");
        } else msg += (line.startsWith("..") ? line.slice(1) : line) + "\r\n";
        continue;
      }
      if (authStep) { authStep = authStep === 1 ? (w("334 UGFzc3dvcmQ6"), 2) : (w("235 ok"), 0); continue; }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO") { sock.write("250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n"); }
      else if (cmd === "HELO") w("250 sink");
      else if (cmd === "AUTH") { if (/LOGIN/i.test(line)) { authStep = 1; w("334 VXNlcm5hbWU6"); } else w("235 ok"); }
      else if (cmd === "MAIL") w("250 ok");
      else if (cmd === "RCPT") { rcpt.push(line.replace(/^RCPT TO:\s*/i, "")); w("250 ok"); }
      else if (cmd === "DATA") { data = true; w("354 go"); }
      else if (cmd === "QUIT") { w("221 bye"); sock.end(); }
      else w("250 ok");
    }
  });
  sock.on("error", () => {});
}).listen(2525, "127.0.0.1", () => console.log("SMTP sink on 2525"));
