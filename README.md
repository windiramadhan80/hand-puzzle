# AeroSuite 🎮🕹️

**AeroSuite** adalah platform game interaktif berbasis Web yang sepenuhnya dikendalikan menggunakan gestur tangan (*Hand Tracking*) memanfaatkan kecerdasan buatan dari **MediaPipe**. 

Bermain game kini tidak lagi membutuhkan mouse atau keyboard, cukup gerakkan tanganmu di depan kamera!

---

## 🌟 Fitur Utama

- **100% Hand-Controlled**: Kontrol penuh menggunakan deteksi tangan secara *real-time*.
- **Turn-based Multiplayer (2 Player)**: Mode bermain bergantian antara Player 1 dan Player 2 dengan sistem timer untuk menentukan siapa yang tercepat atau memiliki skor tertinggi.
- **Performa Tinggi**: Rendering dioptimalkan hingga 60 FPS menggunakan GPU-accelerated canvas.
- **Auto-Leaderboard**: Papan skor otomatis di akhir permainan yang membandingkan performa kedua pemain.

---

## 🕹️ Daftar Game & Cara Bermain

### 1. 🧩 AeroPuzzle
Game menyusun puzzle klasik dari gambar jepretan kamera, kini dengan kontrol tangan!
- **Cara Bermain**:
  1. Pilih mode 1 Player atau 2 Player.
  2. Kamera akan mengambil foto (Snapshot) secara otomatis.
  3. Gambar akan diacak menjadi kepingan puzzle (3x3).
  4. **Gestur**: Gunakan gestur **Pinch (Cubit)** dengan menempelkan ujung jari telunjuk dan jempol untuk mengambil (*Drag*) potongan puzzle. Geser potongan tersebut ke tempat yang diinginkan, lalu lepaskan cubitan (*Drop*).
  5. Susun hingga gambar kembali utuh! Waktu tercepat adalah pemenangnya.

### 2. 🎯 AeroTarget
Game *shooting* (menembak) target yang bergerak dengan cepat untuk menguji refleks tanganmu.
- **Cara Bermain**:
  1. Arahkan *crosshair* (kursor) di layar dengan menggerakkan tanganmu.
  2. **Gestur**: Lakukan gerakan **Pinch (Cubit)** untuk menembakkan laser ke arah target yang muncul di layar.
  3. Kumpulkan skor sebanyak-banyaknya dalam batas waktu 30 detik! Jika bermain berdua, player dengan skor tertinggi menang.

### 3. 🏎️ AeroRacer
Game balap kecepatan tinggi! Uji kelincahan tanganmu untuk menghindari rintangan.
- **Cara Bermain**:
  1. Kamu akan mengendalikan pesawat/mobil di bagian bawah layar.
  2. **Gestur**: Cukup gerakkan tanganmu ke **Kiri** atau ke **Kanan** di depan kamera, dan kendaraan akan mengikuti gerakan tanganmu.
  3. Hindari rintangan yang melaju dari atas layar. 
  4. Permainan berakhir jika kamu menabrak rintangan. Waktu bertahan terlama akan menjadi penentu skor!

---

## 🚀 Cara Instalasi & Menjalankan Lokal

Pastikan Anda sudah menginstal **Node.js** di komputer Anda.

1. **Buka Terminal** di direktori proyek ini.
2. **Install Dependensi**:
   Jalankan perintah berikut untuk menginstal package yang dibutuhkan (terutama Vite):
   ```bash
   npm install
   ```
3. **Jalankan Development Server**:
   ```bash
   npm run dev
   ```
4. **Buka di Browser**: 
   Akses URL yang diberikan di terminal (biasanya `http://localhost:5173` atau sejenisnya).
5. **Izinkan Akses Kamera**: 
   Pastikan Anda menekan **"Allow" / "Izinkan"** ketika browser meminta akses Webcam agar sensor MediaPipe dapat mendeteksi tangan Anda.

---

## 🛠️ Teknologi yang Digunakan
- **HTML5 Canvas & Vanilla JS**: Untuk logika permainan, *physics*, dan rendering grafis berkinerja tinggi.
- **Vite**: Sebagai *bundler* moderen.
- **MediaPipe (Google)**: Modul *Machine Learning* untuk mendeteksi landmark tangan secara *real-time* langsung dari peramban.

Selamat Bermain! 🎮🖐️
