# เอา Pang Fruitzy ขึ้นเซิร์ฟเวอร์

แอปนี้ต้องรันเป็นเซิร์ฟเวอร์ Node.js ที่เปิดค้างไว้ตลอด และต้องมีดิสก์ถาวรไว้เก็บฐานข้อมูล รูปเมนู และสลิป (โฟลเดอร์ `/data`) จึง**ใช้ Vercel หรือ Netlify ไม่ได้** ต้องเป็นที่ที่รัน Docker และผูก volume ได้

สิ่งที่ต้องมีทุกทาง:

- **HTTPS** เพราะเสียงเตือน การสั่น และการแจ้งเตือนบนมือถือลูกค้าทำงานบน HTTPS เท่านั้น
- **รันแค่ 1 เครื่อง (1 instance)** เพราะฐานข้อมูลเป็น SQLite และการอัปเดตสดส่งจากในเครื่อง ห้ามตั้ง scale เป็นหลายเครื่อง
- ตั้งค่า **`STAFF_PIN`** เป็นรหัสที่เดายาก ถ้าไม่ตั้งหรือยังเป็น `1234` เซิร์ฟเวอร์จะไม่ยอมเปิด

| ทาง | เหมาะกับ | ค่าใช้จ่าย | ความยาก |
| --- | --- | --- | --- |
| **A. Railway** (แนะนำ) | อยากได้เร็ว ไม่ต้องดูแลเครื่อง | รายเดือน คิดตามการใช้งาน | ง่ายสุด กดในเว็บ |
| B. Fly.io | อยากให้เซิร์ฟเวอร์อยู่สิงคโปร์ ใกล้ไทย | รายเดือน คิดตามการใช้งาน | ใช้คำสั่งใน terminal |
| C. VPS (DigitalOcean, Vultr, Linode ฯลฯ) | อยากคุมเครื่องเอง | รายเดือนแบบคงที่ | ต้องดูแล Linux เอง |
| D. คอมที่บ้าน/ร้าน + Tailscale Funnel | ไม่อยากเสียเงิน | ฟรี | ต้องเปิดคอมทิ้งไว้ตลอด |

ราคาแต่ละเจ้าเปลี่ยนบ่อย ดูหน้าราคาของเจ้านั้นก่อนสมัคร ร้านเล็กใช้แพ็กเล็กสุดก็พอ

ก่อนเริ่ม: โค้ดล่าสุดอยู่ที่ branch `claude/determined-cori-0yikee` (PR #1) ให้ merge เข้า `master` ก่อน หรือเลือก branch นี้ตอนตั้งค่า deploy

---

## A. Railway (แนะนำ)

1. สมัคร/เข้าสู่ระบบที่ railway.com ด้วยบัญชี GitHub
2. **New Project → Deploy from GitHub repo** เลือก repo `wongpai-sai-duem`
3. เปิด service ที่สร้างขึ้น ไปที่ **Settings**
   - **Root Directory**: `food-order` (Railway จะเจอ `Dockerfile` ในโฟลเดอร์นี้เอง)
   - **Branch**: `master` (หรือ branch ที่มีโค้ดล่าสุด)
4. **Variables** ใส่:
   - `STAFF_PIN` = รหัสพนักงานที่เดายาก
   - `PROMPTPAY_ID` = เบอร์มือถือหรือเลขบัตรที่ผูก PromptPay ของร้าน
   - `SHOP_NAME` = `Pang Fruitzy`
   - ไม่ต้องตั้ง `PORT` เพราะ Railway ใส่ให้เอง
5. คลิกขวาที่ service → **Attach Volume** แล้วตั้ง Mount path เป็น `/data` (สำคัญมาก ถ้าไม่ใส่ เมนู ออเดอร์ และรูปจะหายทุกครั้งที่ deploy ใหม่)
6. **Settings → Networking → Generate Domain** จะได้ลิงก์ HTTPS เช่น `pang-fruitzy.up.railway.app`
7. รอให้ deploy เสร็จ แล้วทำต่อที่หัวข้อ "หลังขึ้นเซิร์ฟเวอร์แล้ว" ด้านล่าง

ใช้ชื่อโดเมนของตัวเองก็ได้ เพิ่มที่ Settings → Networking → Custom Domain แล้วตั้ง DNS ตามที่ Railway บอก

---

## B. Fly.io

ติดตั้ง `flyctl` ตามคู่มือของ Fly แล้ว login จากนั้นในโฟลเดอร์ `food-order`:

```bash
fly launch --no-deploy --region sin
```

```bash
fly volumes create data --region sin --size 1
```

เพิ่มส่วนนี้ใน `fly.toml` ที่ได้มา:

```toml
[mounts]
  source = "data"
  destination = "/data"

[http_service]
  internal_port = 3000
  force_https = true
  auto_stop_machines = "off"
  min_machines_running = 1
```

ตั้งรหัสแล้ว deploy:

```bash
fly secrets set STAFF_PIN=รหัสที่เดายาก PROMPTPAY_ID=0812345678 SHOP_NAME="Pang Fruitzy"
```

```bash
fly deploy
```

จะได้ลิงก์ `https://<ชื่อแอป>.fly.dev` ตั้ง `auto_stop_machines` เป็น `"off"` ไว้ เพราะถ้าเครื่องหลับ ลูกค้าที่เปิดหน้าออเดอร์ค้างไว้จะไม่ได้แจ้งเตือน

---

## C. VPS

เช่าเครื่อง Ubuntu ในสิงคโปร์ ติดตั้ง Docker แล้วรัน:

```bash
git clone https://github.com/AttapolPoo/wongpai-sai-duem.git && cd wongpai-sai-duem/food-order
```

```bash
docker build -t pang-fruitzy .
```

```bash
docker run -d --name pang-fruitzy --restart unless-stopped -p 127.0.0.1:3000:3000 -v pang-data:/data -e STAFF_PIN=รหัสที่เดายาก -e PROMPTPAY_ID=0812345678 -e SHOP_NAME="Pang Fruitzy" pang-fruitzy
```

แล้วตั้ง Caddy เป็นตัวหน้าเพื่อได้ HTTPS อัตโนมัติ (ต้องมีโดเมนที่ชี้มาที่ IP ของเครื่อง) ไฟล์ `/etc/caddy/Caddyfile`:

```
shop.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

---

## D. คอมที่ร้าน + Tailscale Funnel (ฟรี, ลิงก์ถาวร)

ใช้คอม Windows ที่เปิดทิ้งไว้เป็นเซิร์ฟเวอร์ แล้วให้ Tailscale Funnel เปิดลิงก์ HTTPS ถาวรแบบ `https://<ชื่อเครื่อง>.<tailnet>.ts.net`

ตั้งครั้งแรก
1. `npm install` และตั้ง `.env` (`STAFF_PIN` ที่ไม่ใช่ 1234, `PROMPTPAY_ID`)
2. ติดตั้ง Tailscale: `winget install Tailscale.Tailscale` แล้ว login
3. ในหน้า admin ของ Tailscale (บัญชีเดียวกับที่คอมนี้ login): DNS → เปิด **HTTPS Certificates**
4. รัน `tailscale funnel --bg 8080` ครั้งแรกจะได้ลิงก์ให้กดเปิด Funnel ให้เครื่องนี้

เปิดร้านทุกครั้ง (ในโฟลเดอร์ `food-order`)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-shop.ps1
```

สคริปต์จะ build → เปิดร้านที่พอร์ต 8080 → เปิด Funnel → พิมพ์ลิงก์ร้าน/จอครัว/หน้าจัดการ และบันทึก QR เป็น `shop-qr.png`
กด Ctrl+C เพื่อปิดร้าน (ปิด Funnel ให้ด้วย) ลิงก์และ QR เหมือนเดิมทุกครั้ง

ข้อเสีย: ถ้าคอมดับ เน็ตหลุด หรือ Tailscale หลุด ร้านจะปิดไปด้วย

หมายเหตุ: ลิงก์ชั่วคราวของ Cloudflare (trycloudflare.com) และ ngrok ลองแล้วใช้กับเครื่องนี้ไม่ได้
(Cloudflare ไม่สร้าง DNS ให้ลิงก์ ส่วน ngrok ถูก Smart App Control ของ Windows บล็อก)

---

## หลังขึ้นเซิร์ฟเวอร์แล้ว

1. เปิด `https://<โดเมนของร้าน>/admin` ใส่ `STAFF_PIN`
2. **ตั้งค่าร้าน**: ตรวจชื่อร้านกับเลข PromptPay ใส่รายชื่อตึกในคอนโด และจุดรับอาหาร
3. **เมนูอาหาร**: แก้ราคา เปลี่ยนรูปเป็นรูปถ่ายจริงของร้าน (กดที่รูปเพื่อเปลี่ยน) ซ่อนหรือลบเมนูที่ไม่ขาย
4. **ลิงก์ร้าน & QR**: คัดลอกลิงก์ส่งเข้ากลุ่ม LINE ของคอนโด หรือกด "พิมพ์ป้าย QR"
   ต้องทำขั้นนี้จากโดเมนจริงเท่านั้น เพราะลิงก์และ QR จะชี้ไปที่โดเมนที่เปิดอยู่ตอนนั้น
5. ลองสั่งและสแกนจ่ายเองหนึ่งครั้ง เพื่อเช็กว่าชื่อบัญชีที่ขึ้นในแอปธนาคารถูกต้อง
6. เปิด `https://<โดเมนของร้าน>/kitchen` บนแท็บเล็ตหรือมือถือที่ร้าน แล้วกด "แตะเพื่อเปิดเสียงเตือน"

## ตรวจสลิปอัตโนมัติ (EasySlip)

ลูกค้าที่จ่าย PromptPay จะแนบสลิปหลังโอน ถ้าตั้ง `EASYSLIP_API_KEY` ระบบจะเช็คกับธนาคารให้ทันที:
โอนจริง ยอดตรง เข้าบัญชีร้าน โอนหลังสั่ง และไม่เคยใช้สลิปนี้มาก่อน จอครัวจะขึ้นว่า "สลิปผ่าน · รอยืนยันเงินเข้า"
ร้านยังต้องเช็คเงินเข้าในแอปธนาคารแล้วกด "ยืนยันรับเงิน" ทุกครั้ง ออเดอร์ถึงจะเข้าครัว
ถ้าสลิปไม่ผ่าน ลูกค้าเห็นเหตุผลและแนบใหม่ได้ ถ้าระบบตรวจไม่ได้ (โควต้าหมด, ไม่ได้ตั้ง key) ร้านก็เช็คเองแบบเดียวกัน

1. สมัครที่ https://developer.easyslip.com แล้วสร้าง API key (มีทดลองใช้ฟรี 7 วัน หลังจากนั้นเริ่มประมาณ 99 บาท/เดือน ดูราคาล่าสุดในเว็บ)
2. เพิ่มบัญชีธนาคารที่รับเงินของร้านไว้ในหน้าตั้งค่าของ EasySlip ด้วย จะช่วยให้ตรวจบัญชีผู้รับได้แม่นขึ้น
3. ใส่ `EASYSLIP_API_KEY=<key>` ใน `.env` (หรือใน Variables ของเซิร์ฟเวอร์) แล้วเปิดร้านใหม่

## สำรองข้อมูล

ทุกอย่างอยู่ในโฟลเดอร์ `/data` (`shop.db`, `uploads/`, `slips/`) ให้สำรองเป็นระยะ Railway และ Fly มีระบบ snapshot ของ volume ให้ใช้ ส่วน VPS ให้สำรองโฟลเดอร์ของ Docker volume `pang-data`
