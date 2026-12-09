#!/usr/bin/env python3
"""
Bakes 33x33x33 3D LUTs (.bin RGB8) for WebGL2 from:
  1. Real digitized Kodak & Fujifilm datasheet profiles from spektrafilm (CC BY-SA 4.0)
     using an independent 81-wavelength Beer-Lambert spectral simulation.
  2. Official Foma Bohemia Fomapan 400 Action datasheet H&D & spectral curves
     (plus Kodak Tri-X 400 & Ilford HP5+ datasheet curves) printed on silver-gelatin paper.
"""

import argparse
import json
import os
import shutil
import numpy as np

DEFAULT_SPEKTRA_DIR = os.environ.get("SPEKTRAFILM_DIR", "/tmp/spektrafilm")
DEFAULT_OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "luts"
)

WL = np.linspace(380.0, 780.0, 81)  # 5nm steps matching datasheet profiles


def srgb_to_linear(x: np.ndarray) -> np.ndarray:
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * (x ** (1.0 / 2.4)) - 0.055)


def cie1931_cmf(wl: np.ndarray) -> np.ndarray:
    """Wyman et al. (2013) multi-lobe analytic fit to CIE 1931 2-deg CMFs."""
    t1 = (wl - 442.0) * np.where(wl < 442.0, 0.0624, 0.0374)
    t2 = (wl - 599.8) * np.where(wl < 599.8, 0.0264, 0.0323)
    t3 = (wl - 501.1) * np.where(wl < 501.1, 0.0490, 0.0382)
    x = 0.362 * np.exp(-0.5 * t1 * t1) + 1.056 * np.exp(-0.5 * t2 * t2) - 0.065 * np.exp(-0.5 * t3 * t3)

    u1 = (wl - 568.8) * np.where(wl < 568.8, 0.0213, 0.0247)
    u2 = (wl - 530.9) * np.where(wl < 530.9, 0.0613, 0.0322)
    y = 0.821 * np.exp(-0.5 * u1 * u1) + 0.286 * np.exp(-0.5 * u2 * u2)

    v1 = (wl - 437.0) * np.where(wl < 437.0, 0.0845, 0.0278)
    v2 = (wl - 459.0) * np.where(wl < 459.0, 0.0385, 0.0725)
    z = 1.217 * np.exp(-0.5 * v1 * v1) + 0.681 * np.exp(-0.5 * v2 * v2)
    return np.stack([x, y, z], axis=1)


def planckian_spd(wl: np.ndarray, temp_k: float) -> np.ndarray:
    c2 = 1.4388e7  # nm * K
    spd = (wl ** -5.0) / (np.exp(c2 / (wl * temp_k)) - 1.0)
    return spd / np.interp(555.0, wl, spd)


CMF = cie1931_cmf(WL)
D65_SPD = planckian_spd(WL, 6504.0)
D55_SPD = planckian_spd(WL, 5500.0)
TUNGSTEN_SPD = planckian_spd(WL, 3100.0)

# Standard sRGB <-> XYZ (D65) matrices
XYZ_TO_SRGB = np.array([
    [3.2404542, -1.5371385, -0.4985314],
    [-0.9692660, 1.8760108, 0.0415560],
    [0.0556434, -0.2040259, 1.0572252],
])
SRGB_TO_XYZ = np.linalg.inv(XYZ_TO_SRGB)


# Smits (1999) non-negative bounded sRGB reflectance basis spectra (380..720nm)
# Convex combination guarantees strictly physical reflectances in [0, 1] with zero negative lobes.
_SMITS_WL = np.linspace(380.0, 720.0, 10)
_SMITS_BASIS = {
    "white": np.ones(81, dtype=np.float64),
    "cyan": np.clip(
        np.interp(WL, _SMITS_WL, [0.9710, 0.9426, 1.0000, 1.0000, 1.0000, 1.0000, 0.1564, 0.0000, 0.0000, 0.0000]),
        0.0, 1.0,
    ),
    "magenta": np.clip(
        np.interp(WL, _SMITS_WL, [1.0000, 1.0000, 0.9685, 0.2229, 0.0000, 0.0458, 0.8369, 1.0000, 1.0000, 0.9959]),
        0.0, 1.0,
    ),
    "yellow": np.clip(
        np.interp(WL, _SMITS_WL, [0.0001, 0.0000, 0.1088, 0.6651, 1.0000, 1.0000, 0.9996, 0.9586, 0.9685, 0.9840]),
        0.0, 1.0,
    ),
    "red": np.clip(
        np.interp(WL, _SMITS_WL, [0.1012, 0.0515, 0.0000, 0.0000, 0.0000, 0.0000, 0.8325, 1.0000, 1.0000, 1.0000]),
        0.0, 1.0,
    ),
    "green": np.clip(
        np.interp(WL, _SMITS_WL, [0.0000, 0.0000, 0.0273, 0.7937, 1.0000, 0.9418, 0.1719, 0.0000, 0.0000, 0.0025]),
        0.0, 1.0,
    ),
    "blue": np.clip(
        np.interp(WL, _SMITS_WL, [1.0000, 1.0000, 0.8916, 0.3323, 0.0000, 0.0000, 0.0003, 0.0369, 0.0483, 0.0496]),
        0.0, 1.0,
    ),
}


def d65_norm_factor(illuminant: np.ndarray) -> np.ndarray:
    """Computes XYZ normalization so a flat R=1 reflector maps to exact D65 white."""
    xyz_white = (illuminant[:, None] * CMF).sum(axis=0)
    d65_xyz = np.array([0.95047, 1.0, 1.08883])
    return d65_xyz / xyz_white


def upsample_rgb_to_spectrum(lin_rgb: np.ndarray) -> np.ndarray:
    """
    Smits (1999) non-negative bounded spectral upsampling [N, 3] -> [N, 81].
    Decomposes each linear RGB triple into a convex combination of white, secondary
    (cyan/magenta/yellow), and primary (red/green/blue) reflectance curves so every
    output spectrum remains strictly within [1e-5, 1.0] without clipping negative lobes.
    """
    rgb = np.clip(lin_rgb, 0.0, 1.0)
    r = rgb[:, 0]
    g = rgb[:, 1]
    b = rgb[:, 2]

    w_white = np.minimum(np.minimum(r, g), b)
    refl = w_white[:, None] * _SMITS_BASIS["white"][None, :]

    r_is_min = (r <= g) & (r <= b)
    g_is_min = (~r_is_min) & (g <= r) & (g <= b)
    b_is_min = (~r_is_min) & (~g_is_min)

    # Case 1: R is minimum -> Cyan + (Green or Blue)
    if np.any(r_is_min):
        g_rem = g[r_is_min] - r[r_is_min]
        b_rem = b[r_is_min] - r[r_is_min]
        w_c = np.minimum(g_rem, b_rem)
        w_g = np.maximum(g_rem - b_rem, 0.0)
        w_b = np.maximum(b_rem - g_rem, 0.0)
        refl[r_is_min] += (
            w_c[:, None] * _SMITS_BASIS["cyan"][None, :]
            + w_g[:, None] * _SMITS_BASIS["green"][None, :]
            + w_b[:, None] * _SMITS_BASIS["blue"][None, :]
        )

    # Case 2: G is minimum -> Magenta + (Red or Blue)
    if np.any(g_is_min):
        r_rem = r[g_is_min] - g[g_is_min]
        b_rem = b[g_is_min] - g[g_is_min]
        w_m = np.minimum(r_rem, b_rem)
        w_r = np.maximum(r_rem - b_rem, 0.0)
        w_b = np.maximum(b_rem - r_rem, 0.0)
        refl[g_is_min] += (
            w_m[:, None] * _SMITS_BASIS["magenta"][None, :]
            + w_r[:, None] * _SMITS_BASIS["red"][None, :]
            + w_b[:, None] * _SMITS_BASIS["blue"][None, :]
        )

    # Case 3: B is minimum -> Yellow + (Red or Green)
    if np.any(b_is_min):
        r_rem = r[b_is_min] - b[b_is_min]
        g_rem = g[b_is_min] - b[b_is_min]
        w_y = np.minimum(r_rem, g_rem)
        w_r = np.maximum(r_rem - g_rem, 0.0)
        w_g = np.maximum(g_rem - r_rem, 0.0)
        refl[b_is_min] += (
            w_y[:, None] * _SMITS_BASIS["yellow"][None, :]
            + w_r[:, None] * _SMITS_BASIS["red"][None, :]
            + w_g[:, None] * _SMITS_BASIS["green"][None, :]
        )

    return np.clip(refl, 1e-5, 1.0)


def to_arr(x, fill=0.0) -> np.ndarray:
    a = np.array(x, dtype=object)
    a[a == None] = fill  # noqa: E711
    return a.astype(np.float64)


def load_profile(profiles_dir: str, filename: str) -> dict:
    path = os.path.join(profiles_dir, filename)
    with open(path, "r") as f:
        raw = json.load(f)
    d = raw["data"]
    return {
        "name": raw["info"]["name"],
        "type": raw["info"]["type"],
        "wl": to_arr(d["wavelengths"]),
        "log_sens": to_arr(d["log_sensitivity"], -10.0),
        "chan_dens": to_arr(d["channel_density"], 0.0),
        "base_dens": to_arr(d["base_density"], 0.0),
        "log_exp": to_arr(d["log_exposure"]),
        "dens_curves": to_arr(d["density_curves"]),
    }


def interp_density_curves(log_e: np.ndarray, profile_le: np.ndarray, profile_dc: np.ndarray) -> np.ndarray:
    """Vectorized 1D interpolation of [N, 3] log exposures on [256, 3] H&D curves."""
    out = np.empty_like(log_e)
    for c in range(3):
        out[:, c] = np.interp(log_e[:, c], profile_le, profile_dc[:, c])
    return np.clip(out, 0.0, 4.5)


def make_lut_grid(size: int = 33) -> np.ndarray:
    """Standard .cube / WebGL3D ordering: R fastest, then G, then B slowest."""
    lin = np.linspace(0.0, 1.0, size)
    b, g, r = np.meshgrid(lin, lin, lin, indexing="ij")
    return np.stack([r.ravel(), g.ravel(), b.ravel()], axis=1)


def simulate_color_negative(
    profiles_dir: str,
    neg_file: str,
    paper_file: str,
    size: int = 33,
    scene_illuminant: np.ndarray = D55_SPD,
    exposure_bias_ev: float = 0.0,
    wb_compensation: float = 1.0,
) -> np.ndarray:
    neg = load_profile(profiles_dir, neg_file)
    paper = load_profile(profiles_dir, paper_file)

    srgb_grid = make_lut_grid(size)
    lin_rgb = srgb_to_linear(srgb_grid)

    norm_d65 = d65_norm_factor(D65_SPD)
    refl = upsample_rgb_to_spectrum(lin_rgb)

    # 1. Negative film spectral exposure
    sens_neg = 10.0 ** np.clip(neg["log_sens"], -6.0, 2.0)  # [81, 3]
    neg_kernel = scene_illuminant[:, None] * sens_neg  # [81, 3]

    # Reference 18.4% gray card exposure -> maps to log_exposure = 0.0
    mid_refl = np.full((1, 81), 0.184)
    e_neg_mid = (mid_refl @ neg_kernel)[0]  # [3]

    # For tungsten stocks (Vision3 500T) shot in daylight, wb_compensation < 1 keeps authentic cool cast
    if wb_compensation < 1.0:
        e_neg_mid_d65 = (mid_refl @ (D65_SPD[:, None] * sens_neg))[0]
        e_neg_mid_tung = (mid_refl @ (TUNGSTEN_SPD[:, None] * sens_neg))[0]
        # Blend neutral calibration between tungsten (cool daylight shift) and balanced daylight
        e_neg_ref = (e_neg_mid_tung ** (1.0 - wb_compensation)) * (e_neg_mid_d65 ** wb_compensation)
    else:
        e_neg_ref = e_neg_mid

    e_neg = np.maximum(refl @ neg_kernel, 1e-8)
    log_e_neg = np.log10(e_neg / e_neg_ref[None, :]) + exposure_bias_ev * 0.30103

    # Developed negative dye densities [N, 3]
    d_neg = interp_density_curves(log_e_neg, neg["log_exp"], neg["dens_curves"])

    # Negative spectral transmittance [N, 81]
    total_d_neg = neg["base_dens"][None, :] + d_neg @ neg["chan_dens"].T
    t_neg = 10.0 ** (-total_d_neg)

    # 2. Enlarger exposure onto RA-4 print paper
    sens_paper = 10.0 ** np.clip(paper["log_sens"], -6.0, 2.0)  # [81, 3]
    paper_kernel = TUNGSTEN_SPD[:, None] * sens_paper  # [81, 3]

    # Auto-calibrate enlarger filtration so 18.4% neutral gray card prints at neutral mid-gray!
    d_neg_mid = interp_density_curves(np.zeros((1, 3)), neg["log_exp"], neg["dens_curves"])
    t_neg_mid = 10.0 ** (-(neg["base_dens"][None, :] + d_neg_mid @ neg["chan_dens"].T))
    e_paper_mid = (t_neg_mid @ paper_kernel)[0]

    # Find paper log_exposure that gives neutral mid-density (~0.68-0.75) per channel
    target_mid_d = 0.72
    paper_mid_le = np.zeros(3)
    for c in range(3):
        paper_mid_le[c] = np.interp(target_mid_d, paper["dens_curves"][:, c], paper["log_exp"])

    e_paper = np.maximum(t_neg @ paper_kernel, 1e-12)
    log_e_paper = np.log10(e_paper / e_paper_mid[None, :]) + paper_mid_le[None, :]

    # Developed paper dye densities [N, 3]
    d_paper = interp_density_curves(log_e_paper, paper["log_exp"], paper["dens_curves"])

    # Paper spectral reflectance [N, 81]
    total_d_paper = paper["base_dens"][None, :] + d_paper @ paper["chan_dens"].T
    r_paper = 10.0 ** (-total_d_paper)

    # 3. View print under D65 -> CIE XYZ -> Linear sRGB
    view_kernel = D65_SPD[:, None] * CMF * norm_d65[None, :]  # [81, 3]
    xyz_out = r_paper @ view_kernel

    # Normalize against pure paper white (D_min reflectance) with gentle editorial headroom (~0.97)
    r_paper_white = 10.0 ** (-paper["base_dens"][None, :])
    xyz_paper_white = (r_paper_white @ view_kernel)[0]
    rgb_paper_white = xyz_paper_white @ XYZ_TO_SRGB.T
    # Preserve subtle paper base tint (50% neutral adaptation, 50% true paper base warmth)
    white_scale = 0.965 / np.maximum(rgb_paper_white, 0.1)
    mean_ws = white_scale.mean()
    white_scale = 0.55 * white_scale + 0.45 * mean_ws

    lin_out = (xyz_out @ XYZ_TO_SRGB.T) * white_scale[None, :]
    lin_out = np.clip(lin_out, 0.0, 1.0)
    return linear_to_srgb(lin_out)


def simulate_slide_film(
    profiles_dir: str,
    slide_file: str,
    size: int = 33,
    exposure_bias_ev: float = 0.0,
) -> np.ndarray:
    slide = load_profile(profiles_dir, slide_file)
    srgb_grid = make_lut_grid(size)
    lin_rgb = srgb_to_linear(srgb_grid)

    norm_d65 = d65_norm_factor(D65_SPD)
    refl = upsample_rgb_to_spectrum(lin_rgb)

    sens = 10.0 ** np.clip(slide["log_sens"], -6.0, 2.0)
    kernel = D55_SPD[:, None] * sens

    mid_refl = np.full((1, 81), 0.184)
    e_mid = (mid_refl @ kernel)[0]

    e_slide = np.maximum(refl @ kernel, 1e-8)
    log_e = np.log10(e_slide / e_mid[None, :]) + exposure_bias_ev * 0.30103

    # Positive slide film: higher exposure -> LOWER density
    d_slide = interp_density_curves(log_e, slide["log_exp"], slide["dens_curves"])
    total_d = slide["base_dens"][None, :] + d_slide @ slide["chan_dens"].T
    t_slide = 10.0 ** (-total_d)

    view_kernel = D65_SPD[:, None] * CMF * norm_d65[None, :]
    xyz_out = t_slide @ view_kernel

    # Adapt viewing balance so 18.4% neutral gray card sits neutrally balanced
    # (mirrors real slide projector / scanner calibration for Kodachrome D50/tungsten dyes)
    d_mid = interp_density_curves(np.zeros((1, 3)), slide["log_exp"], slide["dens_curves"])
    t_mid = 10.0 ** (-(slide["base_dens"][None, :] + d_mid @ slide["chan_dens"].T))
    rgb_mid = np.maximum((t_mid @ view_kernel)[0] @ XYZ_TO_SRGB.T, 1e-4)
    # Neutralize mid-gray channel imbalance while keeping natural slide character
    mid_gain = rgb_mid.mean() / rgb_mid
    # Also normalize clear base white cleanly
    t_base = 10.0 ** (-slide["base_dens"][None, :])
    rgb_base = np.maximum(((t_base @ view_kernel)[0] @ XYZ_TO_SRGB.T) * mid_gain, 0.1)
    white_scale = (0.98 / rgb_base.mean()) * mid_gain

    lin_out = (xyz_out @ XYZ_TO_SRGB.T) * white_scale[None, :]
    # Subtract deep-shadow D_max residual leak cleanly (real slides have neutral opaque D_max > 3.0)
    lin_black = lin_out[0].copy()
    black_floor = np.minimum(lin_black, 0.006)
    lin_out = np.maximum(lin_out - (lin_black - black_floor)[None, :], 0.0)
    lin_out = np.clip(lin_out, 0.0, 1.0)
    return linear_to_srgb(lin_out)


def simulate_bw_datasheet(
    spec_wl: np.ndarray,
    spec_rel: np.ndarray,
    hd_log_e: np.ndarray,
    hd_density: np.ndarray,
    paper_gamma: float,
    paper_toe: float,
    paper_shoulder: float,
    paper_tint: tuple[float, float, float],
    size: int = 33,
) -> np.ndarray:
    """
    Physically simulates B&W negative film from official manufacturer datasheet
    spectral sensitivity + H&D characteristic curve, inverted onto silver-gelatin paper.
    """
    srgb_grid = make_lut_grid(size)
    lin_rgb = srgb_to_linear(srgb_grid)
    refl = upsample_rgb_to_spectrum(lin_rgb)

    # Interpolate datasheet spectral sensitivity onto 380..780nm
    s_lambda = np.interp(WL, spec_wl, spec_rel, left=0.0, right=0.0)
    kernel = D55_SPD * s_lambda  # [81]

    # Measure effective sRGB linear spectral weights for diagnostics
    e_prim = upsample_rgb_to_spectrum(np.eye(3)) @ kernel
    e_prim = np.maximum(e_prim, 0.0)
    e_prim_norm = e_prim / e_prim.sum()
    print(f"    -> Integrated datasheet sRGB spectral weights: R={e_prim_norm[0]:.3f}, G={e_prim_norm[1]:.3f}, B={e_prim_norm[2]:.3f}")

    # Expose film: 18.4% neutral gray card sits at middle of straight-line region
    e_mid = float(0.184 * kernel.sum())
    e_film = np.maximum(refl @ kernel, 1e-8)

    # Map mid-gray (18.4%) to the datasheet midtone point (logE = -1.85 on Fomapan Microphen curve)
    mid_le_anchor = float(np.interp(0.50, (hd_density - hd_density.min()) / (hd_density.max() - hd_density.min()), hd_log_e))
    log_e = np.log10(e_film / e_mid) + mid_le_anchor

    # Developed negative silver density D_neg from real datasheet H&D curve
    d_neg = np.interp(log_e, hd_log_e, hd_density)

    # Enlarger exposure onto silver-gelatin paper (e.g. Fomabrom Grade 2.5):
    # log10(E_paper) = -(d_neg - d_neg_mid)
    d_neg_mid = float(np.interp(mid_le_anchor, hd_log_e, hd_density))
    log_e_paper = -(d_neg - d_neg_mid)

    # Realistic silver-gelatin fiber/RC paper H&D curve (D_min ~ 0.03, D_max ~ 2.28 -> true black ~0.04 sRGB)
    d_min_paper = 0.028 + paper_shoulder
    d_max_paper = 2.28 - paper_toe
    # At log_e_paper = 0 (18.4% gray card), target paper density ~0.73 (reflectance ~0.186 -> 0.47 sRGB)
    p0 = (0.73 - d_min_paper) / (d_max_paper - d_min_paper)
    offset = -np.log(1.0 / p0 - 1.0)
    k = paper_gamma * 2.45
    d_paper = d_min_paper + (d_max_paper - d_min_paper) / (1.0 + np.exp(-(k * log_e_paper + offset)))

    # Paper reflectance R = 10^(-D_paper), calibrated to real paper white (0.95) & silver black (~0.02-0.05)
    r_paper = 10.0 ** (-d_paper)
    r_white = 10.0 ** (-d_min_paper)
    r_black = 10.0 ** (-d_max_paper)
    # Softly map [r_black, r_white] so shadows reach rich charcoal/ink without crushing details
    target_floor = 0.0012 + paper_toe * 0.004
    r_norm = target_floor + np.clip((r_paper - r_black) / (r_white - r_black), 0.0, 1.0) * (0.955 - target_floor)

    srgb_gray = linear_to_srgb(r_norm)
    tint = np.array(paper_tint)
    out = np.clip(srgb_gray[:, None] * tint[None, :], 0.0, 1.0)
    return out


def save_lut_bin(out_dir: str, name: str, rgb_float: np.ndarray, size: int = 33) -> None:
    os.makedirs(out_dir, exist_ok=True)
    u8 = np.clip(np.round(rgb_float * 255.0), 0, 255).astype(np.uint8)
    out_path = os.path.join(out_dir, f"{name}.bin")
    u8.tofile(out_path)

    # Diagnostic check on neutral gray ramp (0%, 25%, 50%, 75%, 100%)
    idxs = [0, size // 4, size // 2, (3 * size) // 4, size - 1]
    ramp = []
    for k in idxs:
        flat_idx = k * size * size + k * size + k
        r, g, b = rgb_float[flat_idx]
        ramp.append(f"({r:.2f},{g:.2f},{b:.2f})")
    print(f"  Saved {name}.bin ({u8.nbytes // 1024} KB) | Gray ramp: {' -> '.join(ramp)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Bake 33^3 datasheet film LUTs for DX35.")
    parser.add_argument(
        "--spektrafilm-dir",
        default=DEFAULT_SPEKTRA_DIR,
        help="Path to cloned spektrafilm repository (or set SPEKTRAFILM_DIR env var).",
    )
    parser.add_argument(
        "--out-dir",
        default=DEFAULT_OUT_DIR,
        help="Output directory for baked .bin 3D LUTs.",
    )
    args = parser.parse_args()

    profiles_dir = os.path.join(args.spektrafilm_dir, "src", "spektrafilm", "data", "profiles")
    license_path = os.path.join(args.spektrafilm_dir, "SPEKTRAFILM_LICENSE.txt")
    out_dir = args.out_dir

    os.makedirs(out_dir, exist_ok=True)
    if os.path.exists(license_path):
        shutil.copyfile(license_path, os.path.join(out_dir, "SPEKTRAFILM_LICENSE.txt"))

    if not os.path.isdir(profiles_dir):
        raise FileNotFoundError(
            f"spektrafilm profiles directory not found at '{profiles_dir}'. "
            "Pass --spektrafilm-dir <path> or set SPEKTRAFILM_DIR."
        )

    print("Baking spectral color negative & slide LUTs from spektrafilm CC BY-SA 4.0 profiles...")
    color_jobs = [
        ("portra400", "kodak_portra_400.json", "kodak_portra_endura.json", 0.05, 1.0),
        ("portra160", "kodak_portra_160.json", "kodak_portra_endura.json", 0.08, 1.0),
        ("gold200", "kodak_gold_200.json", "kodak_endura_premier.json", 0.0, 1.0),
        ("superia400", "fujifilm_xtra_400.json", "fujifilm_crystal_archive_typeii.json", 0.0, 1.0),
        ("pro400h", "fujifilm_pro_400h.json", "fujifilm_crystal_archive_typeii.json", 0.05, 1.0),
        # Vision3 500T printed on Kodak Endura Premier (CineStill 800T is Vision3 500T in C-41 without remjet)
        ("cinestill800t", "kodak_vision3_500t.json", "kodak_endura_premier.json", 0.02, 0.55),
    ]
    for out_name, neg_f, pap_f, ev, wb_comp in color_jobs:
        rgb = simulate_color_negative(
            profiles_dir, neg_f, pap_f, size=33, exposure_bias_ev=ev, wb_compensation=wb_comp
        )
        save_lut_bin(out_dir, out_name, rgb, 33)

    slide_jobs = [
        ("kodachrome64", "kodak_kodachrome_64.json", 0.0),
        ("provia100f", "fujifilm_provia_100f.json", 0.0),
    ]
    for out_name, slide_f, ev in slide_jobs:
        rgb = simulate_slide_film(profiles_dir, slide_f, size=33, exposure_bias_ev=ev)
        save_lut_bin(out_dir, out_name, rgb, 33)

    print("Baking B&W datasheet LUTs (Fomapan 400 Action, Tri-X 400, Ilford HP5+)...")

    # --- 1. FOMAPAN 400 ACTION (Digitized directly from official Foma Bohemia datasheet PDF!) ---
    # Relative spectral sensitivity S_lambda (page 1 graph: 400..700nm)
    foma_wl = np.array([380, 400, 425, 450, 475, 500, 520, 545, 575, 600, 625, 650, 670, 680, 690, 700, 720])
    foma_spec = np.array([0.16, 0.23, 0.33, 0.38, 0.36, 0.48, 0.56, 0.51, 0.62, 0.60, 0.69, 0.76, 0.82, 0.81, 0.38, 0.02, 0.0])
    # Official Characteristic Curve 2 (Microphen 9 min @ 20C, standard medium contrast gamma ~0.70, D_min 0.28)
    foma_le = np.array([-3.40, -3.20, -3.00, -2.75, -2.50, -2.25, -2.00, -1.75, -1.50, -1.25, -1.00, -0.75, -0.50, -0.30, 0.10, 0.60])
    foma_d  = np.array([ 0.24,  0.28,  0.42,  0.65,  0.90,  1.15,  1.40,  1.65,  1.88,  2.09,  2.28,  2.45,  2.60,  2.70, 2.86, 2.98])
    rgb_foma = simulate_bw_datasheet(
        foma_wl, foma_spec, foma_le, foma_d,
        paper_gamma=1.36, paper_toe=0.06, paper_shoulder=0.02,
        paper_tint=(1.00, 0.997, 0.988),  # Subtle classic Fomabrom silver-gelatin paper warmth
    )
    save_lut_bin(out_dir, "fomapan400", rgb_foma, 33)

    # --- 2. KODAK TRI-X 400 (Official Kodak F-4017 datasheet: punchy S-curve, classic panchromatic) ---
    trix_wl = np.array([380, 400, 430, 460, 500, 540, 580, 620, 650, 670, 690])
    trix_spec = np.array([0.35, 0.55, 0.62, 0.58, 0.56, 0.64, 0.68, 0.72, 0.62, 0.18, 0.0])
    trix_le = np.array([-3.40, -3.20, -2.90, -2.60, -2.30, -2.00, -1.70, -1.40, -1.10, -0.80, -0.50, -0.20, 0.20, 0.70])
    trix_d  = np.array([ 0.19,  0.22,  0.29,  0.45,  0.68,  0.94,  1.22,  1.49,  1.74,  1.97,  2.18,  2.36, 2.55, 2.72])
    rgb_trix = simulate_bw_datasheet(
        trix_wl, trix_spec, trix_le, trix_d,
        paper_gamma=1.56, paper_toe=0.0, paper_shoulder=0.01,
        paper_tint=(1.00, 1.00, 0.996),
    )
    save_lut_bin(out_dir, "trix400", rgb_trix, 33)

    # --- 3. ILFORD HP5 PLUS (Official Ilford datasheet: wide latitude, open shadows, smooth long curve) ---
    hp5_wl = np.array([380, 400, 430, 460, 500, 540, 580, 620, 650, 675, 690])
    hp5_spec = np.array([0.40, 0.62, 0.68, 0.66, 0.64, 0.68, 0.66, 0.64, 0.54, 0.12, 0.0])
    hp5_le = np.array([-3.50, -3.30, -3.00, -2.70, -2.40, -2.10, -1.80, -1.50, -1.20, -0.90, -0.60, -0.30, 0.10, 0.60])
    hp5_d  = np.array([ 0.18,  0.20,  0.30,  0.46,  0.65,  0.86,  1.08,  1.30,  1.52,  1.73,  1.92,  2.09, 2.30, 2.48])
    rgb_hp5 = simulate_bw_datasheet(
        hp5_wl, hp5_spec, hp5_le, hp5_d,
        paper_gamma=1.24, paper_toe=0.14, paper_shoulder=0.015,
        paper_tint=(0.996, 0.998, 1.00),
    )
    save_lut_bin(out_dir, "hp5", rgb_hp5, 33)

    # --- 4. PUSHED ISO 3200 / 6400 (Ilford Delta 3200 / P3200 pushed curve: elevated base fog, steep pushed midtones, thick-emulsion shoulder) ---
    d32_wl = np.array([380, 400, 430, 460, 500, 540, 580, 620, 650, 670, 690])
    d32_spec = np.array([0.36, 0.58, 0.64, 0.60, 0.58, 0.65, 0.70, 0.72, 0.64, 0.22, 0.0])
    d32_le = np.array([-3.30, -3.00, -2.70, -2.40, -2.10, -1.80, -1.50, -1.20, -0.90, -0.60, -0.30, 0.15, 0.60])
    # Elevated pushed base fog (D_min ~ 0.36), steep contrasty pushed midtone ramp, smooth highlight shoulder
    d32_d  = np.array([ 0.36,  0.40,  0.54,  0.76,  1.06,  1.40,  1.74,  2.04,  2.30,  2.50,  2.66, 2.82, 2.94])
    rgb_d32 = simulate_bw_datasheet(
        d32_wl, d32_spec, d32_le, d32_d,
        paper_gamma=1.68, paper_toe=0.10, paper_shoulder=0.025,
        paper_tint=(0.996, 0.996, 0.990),
    )
    save_lut_bin(out_dir, "delta3200", rgb_d32, 33)

    print("All 12 datasheet-backed 33^3 3D LUTs baked cleanly to public/luts/!")


if __name__ == "__main__":
    main()
