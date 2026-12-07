import numpy as np
from typing import Tuple, Dict, Any, Optional
from app.core.logging import logger

class KalmanFilter2D:
    """
    A 2D Kalman Filter with a constant velocity model.
    State vector: [x, y, vx, vy]^T
    Measurement vector: [x_meas, y_meas]^T
    Tuned for indoor WiFi positioning with MLP estimator.
    """
    def __init__(
        self,
        process_noise_std: float = 0.3,      # sigma_q: indoor movement uncertainty (m/s^2) — lower = smoother
        measurement_noise_std: float = 1.8   # sigma_r: MLP accuracy ~1-2m, was 3.0 for WKNN
    ):
        self.q_std = process_noise_std
        self.r_std = measurement_noise_std

    def predict_and_update(
        self,
        state_mean: np.ndarray,      # shape (4,)
        state_cov: np.ndarray,       # shape (4, 4)
        measurement: np.ndarray,     # shape (2,)
        dt: float,
        confidence: float = 1.0
    ) -> Tuple[np.ndarray, np.ndarray]:
        """
        Runs the Kalman prediction and update step.
        Adjusts measurement noise matrix R dynamically based on confidence.
        
        Returns:
            updated_mean: shape (4,)
            updated_cov: shape (4, 4)
        """
        # Ensure correct shapes
        x = state_mean.reshape(4, 1)
        P = state_cov
        z = measurement.reshape(2, 1)

        # 1. State Transition Matrix F (constant velocity model)
        F = np.array([
            [1, 0, dt, 0],
            [0, 1, 0, dt],
            [0, 0, 1,  0],
            [0, 0, 0,  1]
        ], dtype=np.float32)

        # Velocity damping — reduces velocity if user is likely stationary.
        # Damping factor β: at dt=2s indoors, β≈0.85 keeps movement smooth but fades drift.
        beta = max(0.70, 1.0 - 0.075 * dt)   # decays toward 0.70 for long dt
        F[2, 2] = beta
        F[3, 3] = beta

        # 2. Process Noise Covariance Matrix Q (Piecewise White Noise model)
        # Q = [dt^3/3   0      dt^2/2   0     ]
        #     [0        dt^3/3 0        dt^2/2]
        #     [dt^2/2   0      dt       0     ]
        #     [0        dt^2/2 0        dt    ] * sigma_q^2
        dt2 = (dt ** 2) / 2.0
        dt3 = (dt ** 3) / 3.0
        Q = np.array([
            [dt3, 0,   dt2, 0],
            [0,   dt3, 0,   dt2],
            [dt2, 0,   dt,  0],
            [0,   dt2, 0,   dt]
        ], dtype=np.float32) * (self.q_std ** 2)

        # Predict Step
        x_pred = F @ x
        P_pred = F @ P @ F.T + Q

        # 3. Measurement Matrix H
        H = np.array([
            [1, 0, 0, 0],
            [0, 1, 0, 0]
        ], dtype=np.float32)

        # 4. Measurement Noise Covariance Matrix R
        # Scale R dynamically based on confidence. Low confidence -> larger R (rely more on prediction).
        # We clamp confidence to at least 0.05 to avoid division by zero or extreme scaling.
        clamped_conf = max(confidence, 0.05)
        r_var = (self.r_std / clamped_conf) ** 2
        R = np.eye(2, dtype=np.float32) * r_var

        # Update Step
        # Innovation y = z - H * x_pred
        y = z - H @ x_pred
        
        # Innovation Covariance S = H * P_pred * H^T + R
        S = H @ P_pred @ H.T + R
        
        # Kalman Gain K = P_pred * H^T * S^-1
        S_inv = np.linalg.inv(S)
        K = P_pred @ H.T @ S_inv

        # New state mean & covariance
        x_updated = x_pred + K @ y
        # Joseph form covariance update for numerical stability: P = (I - KH)*P*(I - KH)^T + K*R*K^T
        I = np.eye(4, dtype=np.float32)
        KH_diff = I - K @ H
        P_updated = KH_diff @ P_pred @ KH_diff.T + K @ R @ K.T

        return x_updated.flatten(), P_updated

    def serialize_state(self, state_mean: np.ndarray, state_cov: np.ndarray) -> Dict[str, Any]:
        """Convert numpy arrays to lists for Redis/JSON storage."""
        return {
            "mean": state_mean.tolist(),
            "cov": state_cov.tolist()
        }

    def deserialize_state(self, state_dict: Dict[str, Any]) -> Tuple[np.ndarray, np.ndarray]:
        """Convert lists back to numpy arrays."""
        mean = np.array(state_dict["mean"], dtype=np.float32)
        cov = np.array(state_dict["cov"], dtype=np.float32)
        return mean, cov

    def initialize_state(self, x_pos: float, y_pos: float) -> Tuple[np.ndarray, np.ndarray]:
        """Creates initial state mean and covariance."""
        mean = np.array([x_pos, y_pos, 0.0, 0.0], dtype=np.float32)
        # High uncertainty on velocity initially, low uncertainty on position
        cov = np.diag([1.0, 1.0, 10.0, 10.0]).astype(np.float32)
        return mean, cov
