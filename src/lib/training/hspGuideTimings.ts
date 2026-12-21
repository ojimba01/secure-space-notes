// Made by scripts/training-audio/narrate.mjs: when each paragraph of each lesson's recording starts, in seconds.
export const HSP_GUIDE_TIMINGS: Record<string, { starts: number[]; seconds: number }> = {
  "/training/hsp-guide/slide-01.mp3": {
    "starts": [
      0,
      12.7
    ],
    "seconds": 29.3
  },
  "/training/hsp-guide/slide-02.mp3": {
    "starts": [
      0,
      12.5,
      21.9
    ],
    "seconds": 31.8
  },
  "/training/hsp-guide/slide-03.mp3": {
    "starts": [
      0,
      12
    ],
    "seconds": 22.4
  },
  "/training/hsp-guide/slide-04.mp3": {
    "starts": [
      0,
      7.6,
      21.8,
      39
    ],
    "seconds": 45.7
  },
  "/training/hsp-guide/slide-05.mp3": {
    "starts": [
      0,
      14.3
    ],
    "seconds": 27.6
  }
};
