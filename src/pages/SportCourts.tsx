import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, ExternalLink, KeyRound, Monitor, PencilLine, Plus, QrCode, RotateCcw } from "lucide-react";
import { saveCode } from "../score/api";
import { errText, supabase } from "../lib/supabase";
import { Modal } from "../components/ui";
import { derive, hasMatch, normalizeLive, type Live } from "../lib/score";

type Court = { id: number; label: string; live: Live; version: number; updated_at: string; token: string | null; token_expires: string | null };

const scoreUrl = () => `${window.location.origin}/score`;
const boardUrl = (id: number) => `${window.location.origin}/board/${id}`;

/** โต๊ะแข่งขัน: คะแนนสด + ลิงก์กรอกคะแนน (ผู้จัดการแข่งขัน) + ลิงก์ป้ายคะแนน (ทุกคน) — แสดงใน /sports */
export function SportCourts({ team }: { team: boolean }) {
  const [courts, setCourts] = useState<Court[] | null>(null);
  const [err, setErr] = useState("");
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const [share, setShare] = useState(false);
  const [clear, setClear] = useState<Court | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("sport_court_list");
    if (error) { setErr(errText(error)); return; }
    setErr("");
    setCourts(((data ?? []) as Court[]).map((c) => ({ ...c, live: normalizeLive(c.live) })));
  }, []);
  useEffect(() => {
    if (!team) return;
    supabase.rpc("sport_score_code_get").then(({ data, error }) => { if (!error) setCode((data as string | null) ?? null); });
  }, [team]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ดึงคะแนนสดจากเซิร์ฟเวอร์ (setState หลัง await)
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const rpc = async (fn: string, args: object) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) { setErr(errText(error)); return null; }
    await load();
    return data ?? true;
  };
  const addCourt = () => {
    const id = Math.max(0, ...(courts ?? []).map((c) => c.id)) + 1;
    if (id <= 40) rpc("sport_court_save", { p_id: id, p_label: `โต๊ะ ${id}` });
  };
  const newCode = async () => {
    const c = await rpc("sport_score_code_new", {});
    if (typeof c === "string") setCode(c);
  };

  return (
    <section className="card">
      <h3>กรอกคะแนนสด</h3>
      <p className="muted small">
        กรรมการเปิด <b>{window.location.host}/score</b> ในมือถือ (ไม่ต้องล็อกอิน) แตะการ์ดโต๊ะ ใส่รหัสกรรมการ แล้วแตะฝั่งที่ได้แต้ม
        → จอ "ป้ายคะแนน" ของโต๊ะนั้นเปลี่ยนตามทันที · จบคู่แล้วกดยืนยัน ผลเข้าตารางกลุ่ม/สายเอง
      </p>
      {err && <p className="error">{err}</p>}
      {team && code !== undefined && (
        <div className="sc-refcode">
          <div>
            <span className="muted small">รหัสกรรมการ (ทุกโต๊ะ)</span>
            <b>{code ?? "ยังไม่มี"}</b>
          </div>
          <div className="sc-court-actions">
            {code
              ? <button className="btn sm" onClick={() => setShare(true)}><QrCode size={16} />QR สำหรับกรรมการ</button>
              : <button className="btn sm primary" onClick={newCode}><KeyRound size={16} />สร้างรหัส</button>}
            <a className="btn sm" href="/board" target="_blank" rel="noreferrer"><Monitor size={16} />เลือกป้ายคะแนน</a>
          </div>
        </div>
      )}
      {!courts && !err && <div className="spinner" />}
      <div className="sc-courts">
        {courts?.map((c) => {
          const l = c.live;
          const d = hasMatch(l) ? derive(l) : null;
          return (
            <div key={c.id} className="sc-court">
              <div>
                <b>{c.label || `โต๊ะ ${c.id}`}</b>
                <div className="sc-court-live">
                  {d ? <>
                    {l.title} · {l.label}<br />
                    {l.an} <b>{d.won[0]}–{d.won[1]}</b> {l.bn}
                    {d.finished ? (l.saved ? " · จบแล้ว บันทึกผลแล้ว" : " · จบแล้ว รอกรรมการยืนยันผล") : ` · เกมที่ ${d.gameNo} (${d.cur[0]}–${d.cur[1]})`}
                  </> : "ว่าง ไม่มีคู่แข่ง"}
                </div>
              </div>
              <div className="sc-court-actions">
                {team && code && <button className="btn sm primary" onClick={() => { saveCode(code); window.location.assign(`/score?court=${c.id}`); }}><PencilLine size={16} />กรอกคะแนน</button>}
                <a className="btn sm" href={boardUrl(c.id)} target="_blank" rel="noreferrer"><Monitor size={16} />ป้ายคะแนน</a>
                {team && d && <button className="btn sm" onClick={() => setClear(c)}><RotateCcw size={16} />ล้างคะแนนสด</button>}
              </div>
            </div>
          );
        })}
      </div>
      {team && courts && <button className="btn sm" onClick={addCourt}><Plus size={16} />เพิ่มโต๊ะ</button>}

      {share && code && <ShareModal code={code} onClose={() => setShare(false)} onNew={newCode} />}
      {clear && (
        <Modal title={`ล้างคะแนนสด ${clear.label}?`} onClose={() => setClear(null)}>
          <div className="form">
            <p>คะแนนที่กำลังกรอกบนโต๊ะนี้จะหายจากป้ายคะแนน (ผลที่บันทึกเข้าตารางแล้วไม่หาย) ใช้เมื่อกรรมการเลือกคู่ผิด</p>
            <p className="muted small">ถ้าเครื่องกรรมการยังเปิดอยู่และไม่มีเน็ต คะแนนในเครื่องอาจส่งกลับมาอีก ให้กรรมการกด "เลือกคู่อื่น" ด้วย</p>
            <button className="btn big danger" onClick={async () => { await rpc("sport_court_clear", { p_id: clear.id }); setClear(null); }}>ล้าง</button>
            <button className="btn big" onClick={() => setClear(null)}>ยกเลิก</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function ShareModal({ code, onClose, onNew }: { code: string; onClose: () => void; onNew: () => void }) {
  const url = scoreUrl();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { QRCode.toDataURL(url, { width: 480, margin: 1, color: { dark: "#164a9e", light: "#ffffff" } }).then(setQr); }, [url]);
  const copy = (text: string, what: string) => navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => {});
  return (
    <Modal title="สำหรับกรรมการ" onClose={onClose}>
      <div className="form sc-qr">
        {qr && <img src={qr} alt="QR หน้ากรอกคะแนน" />}
        <code>{url}</code>
        <p className="sc-refcode-big">รหัสกรรมการ <b>{code}</b></p>
        <p className="muted small">สแกน → แตะโต๊ะของตัวเอง → ใส่รหัส (ครั้งแรกครั้งเดียว เครื่องจำไว้) · บอกรหัสกับกรรมการเท่านั้น ห้ามโพสต์ในกลุ่มสาธารณะ</p>
        <button className="btn big" onClick={() => copy(`กรอกคะแนน: ${url}\nรหัสกรรมการ: ${code}`, "score")}><Copy size={16} />{copied === "score" ? "คัดลอกแล้ว" : "คัดลอกลิงก์ + รหัส"}</button>
        <button className="btn big" onClick={() => copy(`${window.location.origin}/board`, "board")}><Copy size={16} />{copied === "board" ? "คัดลอกแล้ว" : "คัดลอกลิงก์ป้ายคะแนน"}</button>
        <a className="btn big" href={url} target="_blank" rel="noreferrer"><ExternalLink size={16} />เปิดหน้ากรอกคะแนน</a>
        {confirm ? (
          <>
            <p>รหัสเดิมใช้ไม่ได้ทันที และเครื่องกรรมการทุกโต๊ะที่เข้าไว้แล้วต้องใส่รหัสใหม่ (คะแนนที่กรอกอยู่ไม่หาย)</p>
            <button className="btn big danger" onClick={() => { setConfirm(false); onNew(); }}>สร้างรหัสใหม่</button>
            <button className="btn big" onClick={() => setConfirm(false)}>ยกเลิก</button>
          </>
        ) : (
          <div className="row">
            <button className="btn sm danger" onClick={() => setConfirm(true)}><KeyRound size={16} />สร้างรหัสใหม่</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
