// The edge rings (welded vertex ids) that encircle each limb, from the ground up.
// A ring's centroid is the centre of the limb at that level, whatever the pose — which
// is what lets a joint be read off a mesh that carries no skeleton.
//
//   bottom   bearing surface of the hoof          lo, hi   the two rings bracketing carpus / hock
//   coronet  top of the hoof capsule              top      forelimb: where the forearm meets the trunk (elbow)
//   fetlock  widest part of the fetlock                    hindlimb: mid-gaskin, used for the line of the tibia
export const rings = {
  LF: { bottom: [178, 232, 180, 231, 485, 179, 484, 181, 486], coronet: [260, 254, 256, 255, 253, 258, 259, 257], fetlock: [151, 158, 149, 165, 148, 166, 228, 156], lo: [41, 110, 42, 119, 150, 117, 157, 229], hi: [120, 111, 40, 35, 118, 34, 105, 227], top: [121, 47, 27, 33, 25, 116, 75, 74] },
  RF: { bottom: [457, 456, 413, 414, 489, 415, 487, 416, 488], coronet: [475, 474, 477, 481, 476, 479, 480, 478], fetlock: [391, 384, 452, 383, 400, 386, 399, 393], lo: [355, 310, 451, 309, 398, 385, 392, 397], hi: [352, 450, 302, 304, 360, 358, 301, 361], top: [362, 337, 316, 303, 339, 293, 295, 359] },
  LH: { bottom: [252, 244, 247, 250, 251, 245, 249, 246, 248], coronet: [152, 160, 153, 159, 154, 167, 161, 162], fetlock: [114, 45, 43, 115, 163, 155, 168, 164], lo: [113, 112, 46, 44, 173, 237, 239, 171], hi: [236, 20, 235, 18, 123, 39, 109, 107], top: [122, 172, 240, 21, 19, 38, 108, 106] },
  RH: { bottom: [469, 472, 470, 420, 471, 417, 418, 473, 419], coronet: [388, 412, 394, 402, 387, 396, 390, 404], fetlock: [395, 357, 403, 409, 389, 312, 401, 311], lo: [410, 356, 411, 461, 314, 313, 460, 459], hi: [464, 408, 288, 308, 366, 289, 354, 365], top: [364, 407, 465, 287, 286, 307, 353, 363] },
};
