"""
Corridor-Constrained Particle Filter
=====================================
Maintains N particles on corridor graph nodes.

Algorithm (per WiFi scan):
  1. Predict  — particles randomly walk along corridor edges
  2. Update   — weight by Gaussian RSSI fingerprint likelihood
  3. Resample — systematic resampling when effective N drops below threshold
  4. Estimate — weighted mean position (always on a real corridor node)

Replaces Kalman + crude snap: particles physically cannot leave corridors,
so the blue dot always follows the actual building layout.

State is serialized to JSON and stored in Redis per device.
"""
import random
import numpy as np
from typing import Dict, List, Tuple, Optional

from app.core.logging import logger

N_DEFAULT       = 200     # number of particles
MOVE_PROB       = 0.55    # probability a particle moves one graph edge per predict step
SIGMA_RSSI      = 8.0     # dBm noise model for RSSI likelihood
SIGMA_INIT      = 5.0     # metres of uncertainty at initialization
RESAMPLE_THRESH = 0.5     # resample when Neff < threshold * N


class CorridorParticleFilter:
    """
    Per-device, per-floor corridor-constrained particle filter.
    Initialize once per floor; serialize between requests via Redis.
    """

    # ------------------------------------------------------------------
    def __init__(self, hospital_name: str, floor: int, n_particles: int = N_DEFAULT):
        from app.positioning.routing import get_corridor_graph

        self.hospital_name = hospital_name
        self.floor         = floor
        self.n             = n_particles

        graph = get_corridor_graph(hospital_name)

        # Collect corridor nodes for this floor
        self.nodes: List[Tuple[float, float, int]] = [
            nd for nd in graph.keys() if nd[2] == floor
        ]

        # Build adjacency index (same-floor only)
        node_to_idx = {nd: i for i, nd in enumerate(self.nodes)}
        self.adj: Dict[int, List[int]] = {}
        for i, nd in enumerate(self.nodes):
            self.adj[i] = [
                node_to_idx[nb]
                for nb, _w in graph.get(nd, [])
                if nb[2] == floor and nb in node_to_idx
            ]

        self.pidx:        np.ndarray = np.zeros(n_particles, dtype=np.int32)
        self.weights:     np.ndarray = np.ones(n_particles, dtype=np.float64) / n_particles
        self.initialized: bool       = False

    # ------------------------------------------------------------------
    # Filter steps
    # ------------------------------------------------------------------

    def initialize(self, x: float, y: float) -> None:
        """Spread particles around the initial position estimate on the corridor graph."""
        if not self.nodes:
            logger.warning(f"PF: no corridor nodes for floor {self.floor} — skipping init.")
            return

        xs = np.array([nd[0] for nd in self.nodes], dtype=np.float64)
        ys = np.array([nd[1] for nd in self.nodes], dtype=np.float64)
        dists = np.sqrt((xs - x) ** 2 + (ys - y) ** 2)

        # Gaussian kernel centred on initial estimate
        raw_w = np.exp(-dists ** 2 / (2 * SIGMA_INIT ** 2)) + 1e-9
        raw_w /= raw_w.sum()

        self.pidx        = np.random.choice(len(self.nodes), size=self.n, p=raw_w, replace=True)
        self.weights[:]  = 1.0 / self.n
        self.initialized = True
        logger.debug(f"PF init: {self.n} particles on floor {self.floor} near ({x:.1f},{y:.1f})")

    def predict(self) -> None:
        """Random walk: each particle independently moves to an adjacent corridor node."""
        move_flags = np.random.random(self.n) < MOVE_PROB
        for i in np.where(move_flags)[0]:
            adj = self.adj.get(int(self.pidx[i]), [])
            if adj:
                self.pidx[i] = random.choice(adj)

    def update(
        self,
        scan_vector:        np.ndarray,   # shape (M,)  observed RSSI
        fingerprint_matrix: np.ndarray,   # shape (F, M) reference RSSI at fingerprint locs
        ref_points:         np.ndarray,   # shape (F, 2) x,y of each fingerprint
    ) -> None:
        """
        Multiply each particle weight by P(scan | particle location).
        We approximate P using a Gaussian over the RSSI residual at the
        nearest fingerprint reference point to each particle node.
        """
        if not self.initialized or fingerprint_matrix.shape[0] == 0:
            return

        fp_x = ref_points[:, 0]  # (F,)
        fp_y = ref_points[:, 1]  # (F,)

        for i in range(self.n):
            nd  = self.nodes[int(self.pidx[i])]
            px, py = nd[0], nd[1]

            # Nearest fingerprint to this particle
            dists_fp = np.sqrt((fp_x - px) ** 2 + (fp_y - py) ** 2)
            near     = int(np.argmin(dists_fp))
            expected = fingerprint_matrix[near]  # (M,)

            # Compare dimensions where at least one of scan or expected AP is active
            valid = (scan_vector > -99.5) | (expected > -99.5)
            if valid.sum() == 0:
                continue

            v_scan = np.where(scan_vector <= -99.5, -95.0, scan_vector)
            v_exp = np.where(expected <= -99.5, -95.0, expected)

            diff = v_scan[valid] - v_exp[valid]
            mean_sq_diff = float(np.mean(diff ** 2))
            log_lkl = -0.5 * mean_sq_diff / (SIGMA_RSSI ** 2)
            self.weights[i] *= max(np.exp(log_lkl), 1e-300)

        # Normalise weights
        w_sum = self.weights.sum()
        if w_sum < 1e-10:
            self.weights[:] = 1.0 / self.n
        else:
            self.weights /= w_sum

    def resample(self) -> None:
        """Systematic resampling — O(N), maintains diversity."""
        cumsum = np.cumsum(self.weights)
        cumsum[-1] = 1.0  # numerical safety

        step    = 1.0 / self.n
        start   = np.random.uniform(0.0, step)
        markers = start + step * np.arange(self.n)

        new_pidx = np.searchsorted(cumsum, markers).clip(0, self.n - 1)
        self.pidx        = self.pidx[new_pidx]
        self.weights[:]  = 1.0 / self.n

    def effective_n(self) -> float:
        """Neff = 1 / sum(w^2).  Low → particle diversity has collapsed → resample."""
        return float(1.0 / np.sum(self.weights ** 2))

    def estimate(self) -> Tuple[float, float]:
        """Weighted mean position over the particle cloud."""
        if not self.nodes or not self.initialized:
            return (0.0, 0.0)

        xs = np.array([self.nodes[int(i)][0] for i in self.pidx], dtype=np.float64)
        ys = np.array([self.nodes[int(i)][1] for i in self.pidx], dtype=np.float64)
        x  = float(np.average(xs, weights=self.weights))
        y  = float(np.average(ys, weights=self.weights))
        return x, y

    # ------------------------------------------------------------------
    # Redis serialization
    # ------------------------------------------------------------------

    def to_dict(self) -> dict:
        return {
            "hospital_name": self.hospital_name,
            "floor":         self.floor,
            "n":             self.n,
            "pidx":          self.pidx.tolist(),
            "weights":       self.weights.tolist(),
            "initialized":   self.initialized,
        }

    @classmethod
    def from_dict(cls, data: dict) -> "CorridorParticleFilter":
        pf               = cls(data["hospital_name"], data["floor"], data.get("n", N_DEFAULT))
        pf.pidx          = np.array(data["pidx"],    dtype=np.int32)
        pf.weights       = np.array(data["weights"], dtype=np.float64)
        pf.initialized   = bool(data.get("initialized", False))
        return pf
