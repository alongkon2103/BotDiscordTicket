# Message Studio

เว็บ console สำหรับบอทเดิม รองรับ TH / EN / JP / CN / KR / VN โดยทีมงานเขียนทุกคำแปลเอง ไม่เรียกบริการแปลอัตโนมัติ

## เปิดผ่านแอดมิน Aclassstore

เข้า https://aclassstore.com/th/admin/discord-studio หรือเลือก “ประกาศ Discord” ในเมนูการตลาด
ใช้บัญชีเว็บไซต์ที่มี role `admin` เท่านั้น; ไม่ต้องกรอกรหัส console แยก
หน้าเว็บและทุกคำขอ API/รูปตรวจสิทธิ์แอดมิน ก่อนส่งต่อผ่าน loopback ไปบอทด้วย HMAC อายุสั้นและ nonce ป้องกัน replay
คีย์ `DISCORD_STUDIO_BRIDGE_SECRET` อยู่ใน `.env` ของเว็บไซต์ และ `bridgeSecret` ใน `data/console-auth.json` ของบอท ห้ามใส่ใน `NEXT_PUBLIC_*`, URL หรือ frontend
ไม่เพิ่มตารางหรือแก้ schema ฐานข้อมูล
หน้า console ใช้สี ฟอนต์ และโหมดมืด/สว่างจากหน้าแอดมินโดยตรง พร้อมแถบค้นหา/เลือกข้อความแทน sidebar ซ้ำ
ความสูงปรับตามเนื้อหา เพื่อเลื่อนหน้าจอเดียวกับเว็บ; กล่องตั้งค่าและข้อความแจ้งผลจัดตำแหน่งตามพื้นที่หน้าจอที่มองเห็น

## เปิด console สำรองผ่าน Windows

ดับเบิลคลิก `Open Message Studio.cmd` หรือรัน:

```powershell
.\scripts\console-tunnel.ps1
```

เข้า http://127.0.0.1:3710 และใช้รหัสผ่านจาก `data-local/console-password.txt`
ไฟล์นี้ไม่ถูก commit; ไม่ควรส่งรหัสผ่านลงห้อง Discord หรือแนบไปกับรายงาน
หากมี tunnel ที่ตรงกับบริการอยู่แล้ว launcher จะใช้ตัวเดิม หากพอร์ตเป็นโปรแกรมอื่นจะไม่ปิดโปรแกรมนั้น

ปิดเฉพาะ tunnel ที่ launcher นี้เปิด:

```powershell
.\scripts\console-tunnel.ps1 -Stop
```

SSH alias `gamestore-bot-console` forward `127.0.0.1:3710` ไป VPS พอร์ตเดียวกัน
ใช้ key และ host ของ `gamestore-prod` โดยไม่มีการเปลี่ยน database tunnel เดิม
console บน VPS ฟังเฉพาะ loopback; ไม่ต้องเปิดพอร์ต 3710 ที่ firewall และไม่ต้องมี GUI บน Linux

## สร้างและเผยแพร่ข้อความ

1. สร้างข้อความและตั้งชื่อภายในเพื่อค้นหาภายหลัง
2. เขียนแต่ละภาษาในแท็บ TH / EN / JP / CN / KR / VN ใช้ toolbar หรือ Markdown
3. เลือก emoji ของเซิร์ฟเวอร์หรือ Unicode, แนบไฟล์ต่อภาษา, ตั้งภาษาหลักและเปิด/เรียงภาษา
4. บันทึกร่าง และตรวจ preview; ภาษาว่างหรือภาษาที่ปิดจะไม่ปรากฏใน dropdown
5. กดส่ง ตรวจห้อง/จำนวนข้อความ/ภาษาหลัก แล้วกดยืนยัน

ไม่มี Embed หรือกรอบใน Discord ใช้ข้อความธรรมดาและ dropdown
ข้อความหลักเกิน 2,000 ตัวอักษรแบ่งเป็นหลายข้อความ
เลือก dropdown แล้วเห็นข้อความและรูปเฉพาะคนเลือก ไม่เปิด Modal และไม่มีแถบคำเตือนฟอร์ม
สลับภาษาในข้อความส่วนตัวเดิมได้ หรือกด dropdown ที่โพสต์หลักซ้ำเพื่อแก้ข้อความส่วนตัวเดิม
หากข้อความยาว แบ่งเป็นหน้าและแสดง Previous/Next; รูปและไฟล์อยู่หน้าแรกของแต่ละภาษา
แนบรูปต่างกันในแต่ละแท็บภาษาได้ รวมทั้งประกาศที่มีเฉพาะรูป
กด “ปิด / Close” เพื่อลบข้อความส่วนตัวของตนเอง
เมื่อ token ของ Discord หมดอายุ (ประมาณ 14 นาทีหากไม่กดตัวควบคุมส่วนตัว) จะเปิดข้อความส่วนตัวใหม่ในการเลือกครั้งถัดไป
หากบอทรีสตาร์ตหรือผู้ใช้กด Dismiss เอง การเลือกครั้งถัดไปอาจเปิดข้อความส่วนตัวใหม่
แต่ละคนเลือกภาษาได้อิสระ โดยไม่แก้ข้อความสาธารณะ
รูปแบบข้อความจำกัดตาม Discord Markdown: ไม่รองรับฟอนต์/สี/ตารางหรือจัดหน้าเหมือน Word ทุกอย่าง
ไฟล์แนบสูงสุด 8 MiB ต่อไฟล์ และสิบไฟล์ต่อภาษา; รองรับ PNG/JPG/GIF/WebP/PDF/ZIP/TXT/CSV/JSON/MD
ชื่อไฟล์ภาษาไทย/CJK เก็บชื่อเดิมใน console และคำอธิบายไฟล์ แต่ใช้ชื่อ ASCII ที่แน่นอนเมื่ออัปโหลดไป Discord เพื่อเลี่ยงการเปลี่ยนชื่อไฟล์ของ Discord

บันทึกร่างไม่แก้โพสต์ที่ส่งแล้ว กด “อัปเดตโพสต์นี้” ในรายการด้านล่างเพื่ออัปเดตเฉพาะปลายทางนั้น
ระบบตรวจเลข revision เพื่อไม่ส่งร่างที่เปลี่ยนหลัง preview และเก็บ snapshot เดิมให้คำแปลส่วนตัวที่ยังเปิดอยู่

## โหมดทดสอบและเปิดใช้งานจริง

เริ่มต้นจำกัดการส่งไว้ใน `#multilingual-test` เฉพาะ Dev Team, Admin และบอท
เจ้าของเซิร์ฟเวอร์และผู้มี Administrator ยังคงมีสิทธิ์ตามกลไก Discord
ตรวจสิทธิ์ห้องอีกครั้งก่อนการส่ง หากห้องถูกเปิดให้คนทั่วไป ระบบจะหยุดส่ง

เมื่อทีมตรวจแล้วพร้อมเปิดจริง ไป “ตั้งค่าภาษาและการเผยแพร่” เลือกห้องที่อนุญาต เปิด production และพิมพ์ `ENABLE PRODUCTION`
การเปิด production ไม่ส่งข้อความเอง; ทุกโพสต์ยังต้องกดยืนยันในหน้าส่งข้อความ

## ข้อผิดพลาดและการกู้คืน

- ถ้าพบ “ต้องซ่อมหรือทำต่อ” กด Retry ของโพสต์เดิม ไม่สร้างโพสต์ใหม่
- ถ้าการเชื่อมต่อขาดและไม่แน่ใจว่า Discord รับข้อความหรือยัง ระบบจะไม่ส่งซ้ำโดยอัตโนมัติ
  ใช้ “ตรวจข้อความที่ส่งค้าง”: ตรวจห้องแล้วกรอก Message ID ของข้อความที่ถูกต้อง หรือยืนยัน `CONFIRMED ABSENT` เมื่อไม่มีข้อความนั้นจริง ๆ
- ถ้าโพสต์ถูกลบหรือบอทเสียสิทธิ์ ระบบแสดง error; ให้คืนข้อความ/สิทธิ์หรือเผยแพร่ใหม่อย่างตั้งใจ
- ถ้าล็อกอินหมดอายุ ให้ล็อกอินใหม่; ร่างที่ยังเปิดอยู่จะถูกเก็บไว้ในหน่วยความจำของหน้าเดิม
- หากอยู่ในแอดมิน ใช้ลิงก์ล็อกอินในแท็บใหม่ แล้วกลับมากด “เชื่อมต่ออีกครั้ง”; ร่างยังอยู่แม้การเชื่อมต่อครั้งแรกไม่สำเร็จ
- รีสตาร์ตบอททำให้ console สำรองต้องล็อกอินใหม่ แต่ข้อมูลร่าง/โพสต์/snapshot อยู่บน disk และ dropdown ยังใช้ได้

## Linux deployment / backup

แอปเดิม: `/var/www/BotDiscordTicket`, PM2 `botdiscord`

```sh
npm ci --no-audit --no-fund
npm run prisma:generate # postinstall ทำให้อัตโนมัติ; รันซ้ำเพื่อตรวจขั้นตอน deploy
npm run console:build
npm test
node scripts/provision-console.js # เฉพาะครั้งแรก; ไม่พิมพ์ secret
pm2 restart botdiscord
curl http://127.0.0.1:3710/health
```

ข้อมูลแยกจาก Ticket:
- `data/multilingual.json`: documents, publication operations, immutable snapshots, media metadata, settings
- `data/multilingual-media/`: ไฟล์แนบซึ่งอ่านผ่าน authenticated console เท่านั้น
- `data/console-auth.json`: password hash, session secret และ server-only bridge secret (mode 0600)
- `data/console-password.txt`: รหัสผ่านตั้งต้นสำหรับส่งผ่าน SSH อย่างเป็นส่วนตัว

สำรอง `data/`, โค้ด, package/lock และ `console-dist/` ก่อน deploy; ห้ามนำข้อมูลทดสอบจาก `data-local/dev/` ไปทับข้อมูลจริง
หาก rollback ให้คืนโค้ด/package/lock/compiled assets จาก backup, `npm ci` แล้ว restart `botdiscord`
หากคืน package เก่าที่ยังไม่มี postinstall ให้รัน `npm run prisma:generate` ก่อน restart ด้วย
เก็บ `data/multilingual.json` และ media ล่าสุดไว้ระหว่าง rollback เพื่อไม่สูญเสียโพสต์/งานที่กำลังทำ
ถ้าเลิกใช้ console ชั่วคราว ย้าย `data/console-auth.json` ออกจากชื่อเดิมแล้ว restart; บอท Ticket ทำงานต่อได้

## Verification commands

```sh
npm test
npm run console:build
```

ทดสอบ UI แบบ isolated ไม่เชื่อม Discord:

```sh
node scripts/console-dev.js
node scripts/check-console-browser.js
node scripts/make-language-samples.js
node scripts/check-console-admin-browser.js
```

ใช้ Edge ที่ติดตั้งแล้วแบบ headless ภาพตรวจอยู่ใน `data-local/screenshots/`
การตรวจ interaction handler/API ไม่แทนการคลิก dropdown ด้วยบัญชีผู้ใช้ Discord จริง; ก่อนเปิดใช้สาธารณะให้ Dev/Admin คลิกทดสอบในห้องส่วนตัวหนึ่งครั้ง

### แอดมิน release 2026-11-27

เว็บ production ใช้ symlink `.next` ไป release ที่สร้างแยกไว้ ต้องใช้ source จาก release ที่กำลังให้บริการเป็น baseline เสมอ ไม่ใช้โฟลเดอร์หลักซึ่งอาจเก่ากว่า และไม่คัดลอกงานอื่นที่ยังไม่ได้ deploy จากเครื่องพัฒนา
ขั้นตอนล่าสุดตามคำสั่งผู้ใช้: commit/push เว็บไซต์ก่อน แล้วให้ VPS fetch commit เดียวกันไป build ไม่ deploy source ด้วย archive หรือการคัดลอกไฟล์
ใน repo เว็บไซต์มี `scripts/deploy-verified-release.py`: เตรียม release จาก Git โดยเทียบ source ของรุ่นที่รันจริงกับ baseline และตรวจไฟล์/HEAD บน VPS ซ้ำก่อนสลับ
สร้าง Next แบบ webpack (2 workers) ใช้ font cache ที่มีอยู่บน VPS เมื่อ Google Fonts ดาวน์โหลดไม่ได้ แล้วทดสอบ release บน loopbackก่อน activate
หลังสลับตรวจ `/api/deployment-version` ซึ่งฝัง SHA ตอน build เทียบกับ Git บนเครื่อง, remote, VPS และ build manifest
การสำรองและการกู้คืนเก็บ source, staged edits, Git HEAD และ build เดิม โดยไม่แก้ schema ฐานข้อมูล
เก็บ build เดิมและ backup ไว้สำหรับ rollback และเก็บข้อมูล multilingual/media ล่าสุดไว้เสมอ

เปิดใช้งานหน้าแอดมินแล้วที่ https://aclassstore.com/th/admin/discord-studio (website main `bcd7d8e`)
ทดสอบจริงผ่านทั้งสองธีม มือถือ การอัปโหลด/บันทึก/ลบร่าง การกลับเข้าสู่ระบบ และสิทธิ์ admin-only
บอทผ่าน 42 tests และตรวจรูปครบ 6 ภาษากับ Discord API; ตัวอย่างยังอยู่ในห้องทดสอบส่วนตัวเท่านั้น
