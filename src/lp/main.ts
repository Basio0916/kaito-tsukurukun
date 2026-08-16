// 紹介ページ(index.html)の少量のスクリプト。本文は HTML に静的に載っているので、
// ここが動かなくてもページは読める。役割は 3 つ:
//   1) Vercel Web Analytics の注入と CTA / サンプル DL の計測
//   2) 動きを減らす設定の人には動画を自動再生しない(静止画 + 再生ボタン)
//   3) スクロールで節をふわっと出す(reveal)。IntersectionObserver が無ければ全部表示
// ログイン済みの /app への送りは index.html の <head> にインラインで置いてある(描画前に飛ばすため)。
import { inject, track } from "@vercel/analytics";

inject();

// CTA / DL の計測。data-track にイベント名、data-position に場所。
document.querySelectorAll<HTMLAnchorElement>("a[data-track]").forEach((a) => {
  a.addEventListener("click", () => {
    const name = a.dataset.track;
    if (!name) return;
    const position = a.dataset.position;
    track(name, position ? { position } : undefined);
  });
});

// 動きを減らす設定: 自動再生をやめて、ポスターと再生操作を出す。
const video = document.getElementById("demo-video") as HTMLVideoElement | null;
if (video && matchMedia("(prefers-reduced-motion: reduce)").matches) {
  video.autoplay = false;
  video.removeAttribute("autoplay");
  video.pause();
  video.controls = true;
  video.load(); // autoplay 解除後にポスターへ戻す
} else if (video) {
  // autoplay 属性が効かなかったとき(バックグラウンドで開かれた等)の保険。
  // muted なので play() は許可される。失敗しても静止画(poster)が出るだけ。
  const kick = () => {
    if (video.paused) video.play().catch(() => {});
  };
  kick();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") kick();
  });
}

// サンプル画像の拡大表示(<dialog>)。カード内の画像を大きく出す。背景クリック・×・Esc で閉じる。
const dialog = document.getElementById("zoom-dialog") as HTMLDialogElement | null;
const zoomImage = document.getElementById("zoom-image") as HTMLImageElement | null;
if (dialog && zoomImage && typeof dialog.showModal === "function") {
  document.querySelectorAll<HTMLButtonElement>("[data-zoom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const img = btn.querySelector("img");
      if (!img) return;
      zoomImage.src = img.currentSrc || img.src;
      zoomImage.alt = img.alt;
      dialog.showModal();
    });
  });
  const close = () => dialog.close();
  dialog.querySelector("[data-zoom-close]")?.addEventListener("click", close);
  zoomImage.addEventListener("click", close);
  // 画像の外(backdrop)をクリックしたら閉じる
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener("close", () => {
    zoomImage.removeAttribute("src");
  });
}

// スクロールでの表示。
const reveals = document.querySelectorAll<HTMLElement>(".reveal");
if ("IntersectionObserver" in window && reveals.length > 0) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
  );
  reveals.forEach((el) => io.observe(el));
} else {
  document.documentElement.classList.add("no-observer");
}
