# Beam Pult

Beam (moving head, masalan **Beam 280**) chiroqlarini **telefondan** boshqarish uchun dastur.

```
Telefon / planshet  ──Wi-Fi──▶  Kompyuter (Beam Pult)  ──USB-DMX──▶  Beam 1 ─▶ Beam 2 ─▶ Beam 3 …
```

- Telefonda brauzer ochiladi, ilova o'rnatish shart emas.
- Bir vaqtda bir nechta telefon yoki planshet ulanishi mumkin, hammasida holat bir xil ko'rinadi.
- Effektlar kompyuterda ishlaydi, shuning uchun telefon uzilib qolsa ham chiroqlar to'xtamaydi.

## Imkoniyatlar

- **Harakat:** barmoq bilan pan/tilt pad, aniq rejim, markazga qaytarish, harakat tezligi.
- **Nur:** dimmer, strob, fokus, prizma va uning aylanishi, frost, master, BLACKOUT.
- **Rang** (14 ta) va **gobo** tugmalari.
- **Harakat effektlari:** aylana, 8 shakl, chapga-o'ngga, to'lqin, tartibsiz, yelpig'ich. Tezlik, hajm va tarqalish sozlanadi.
- **Nur effektlari** (BPM bo'yicha): rang quvlash, kamalak, navbatma-navbat, puls, chaqmoq. BPM'ni **TAP** tugmasi bilan musiqaga moslash mumkin.
- **24 ta sahna:** hozirgi holatni saqlab, bitta bosishda qayta yoqish.
- **Ko'rinish:** uskunasiz sinash uchun taxminiy simulyator.
- **Sozlamalar:** beamlar soni va DMX manzillari, pan/tiltni teskari qilish, lampani yoqish/o'chirish/reset, DMX kanalni qo'lda tekshirish, profil (kanallar jadvali).

## Kerakli uskunalar

1. **Kompyuter** (Windows, macOS yoki Linux) va unga o'rnatilgan [Node.js](https://nodejs.org) (LTS versiya).
2. **USB-DMX adapter.** Quyidagilardan biri:
   - *Open DMX USB / FTDI* turidagi arzon adapter. Sozlamada: "USB-DMX: Open DMX / FTDI".
   - *ENTTEC DMX USB Pro* yoki unga mos adapter. Sozlamada: "ENTTEC DMX USB Pro".
   - yoki *Art-Net node* (Wi-Fi/LAN orqali DMX). Sozlamada: "Art-Net".
3. **DMX kabel(lar):** adapter → 1-beam → 2-beam → … ketma-ket ulanadi. Oxirgi beamga terminator (120 Ω) qo'yish tavsiya qilinadi.

## O'rnatish va ishga tushirish

**Windows:** `beam-pult` papkasidagi **`start-windows.bat`** faylini ikki marta bosing. Birinchi safar kerakli fayllar o'zi o'rnatiladi.

**Boshqa tizimlar:**
```bash
cd beam-pult
npm install
npm start
```

Ekranda shunday yozuv chiqadi:
```
Telefondan oching: http://192.168.1.5:8080
```
Telefon kompyuter bilan **bitta Wi-Fi**'ga ulangan bo'lishi kerak. Shu manzilni telefon brauzerida oching, so'ng "Bosh ekranga qo'shish" orqali ilova kabi o'rnatib oling.

> Windows "Brandmauer" (Firewall) ruxsat so'rasa, **Xususiy tarmoqlar** uchun ruxsat bering, aks holda telefon ulana olmaydi.

## Birinchi sozlash

1. **Har bir beam menyusida:** DMX rejim **16 kanal**. Manzillar: 1-beam `001`, 2-beam `017`, 3-beam `033`, 4-beam `049` va hokazo (har biriga 16 tadan).
2. **Telefonda ⚙ Sozlamalar:**
   - Uskuna turini va USB portni tanlang.
   - Beamlar sonini kiriting, so'ng **"Manzillarni avtomatik qo'yish"** tugmasini bosing.
   - **Saqlash**.
3. Yuqoridagi holat yozuvi yashil bo'lsa, ulanish tayyor.
4. **"To'liq yoq"** tugmasini bosing va pad'da barmoqni yurgizib ko'ring.

### Agar rang/gobo/harakat noto'g'ri ishlasa

Beam 280'ning turli ishlab chiqaruvchilarida kanallar tartibi farq qiladi. Uni quyidagicha to'g'rilaysiz:

1. Beam yo'riqnomasidagi **DMX kanallar jadvalini** oching.
2. Sozlamalardagi **"Beam profili"** maydonida `map` bo'limini jadvalga moslang (masalan `"pan": 9` degani pan 9-kanalda).
3. `colors` va `gobos` ro'yxatidagi `value` qiymatlarini ham yo'riqnoma bo'yicha yozing.
4. Aniq qiymatni bilmasangiz, **"Kanal tekshiruvi"** bo'limida manzilni kiritib, slayderni sekin suring va qaysi qiymatda nima bo'lishini kuzating.

Lampa (razryad lampa) DMX orqali yoqiladigan modellarda `control` bo'limidagi `lampOn`, `lampOff`, `reset` qiymatlarini ham yo'riqnoma bo'yicha to'g'rilang. Ko'p beamlarda lampani beam menyusining o'zidan avtomatik yoqiladigan qilib qo'yish ham mumkin.

## Tekshirish

```bash
npm test
```
