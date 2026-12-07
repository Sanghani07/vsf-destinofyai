"""
GradientBoosting + MLP Ensemble Indoor Positioning Model
=========================================================
Trains on the building's WiFi fingerprint database (RSSI vectors → x,y coordinates).
Uses:
  1. Data augmentation (5x via Gaussian noise addition to active RSSIs)
  2. Feature engineering (calculating active AP count, mean, max, min, std dev)
  3. Ensemble: 60% GradientBoosting + 40% MLP
"""
from typing import Dict, Optional, Tuple
import numpy as np
from app.core.logging import logger

try:
    from sklearn.ensemble import GradientBoostingRegressor
    from sklearn.neural_network import MLPRegressor
    from sklearn.preprocessing import StandardScaler
    from sklearn.pipeline import Pipeline
    HAS_SKLEARN = True
except (ImportError, Exception) as err:
    logger.warning(f"scikit-learn is not available or blocked by system policy: {err}. Using pure NumPy WKNN positioning.")
    HAS_SKLEARN = False


def engineer_features(rssi_matrix: np.ndarray) -> np.ndarray:
    """
    Computes additional statistical features from the RSSI matrix to assist regression.
    Features:
      - Raw normalized RSSI values (scaled linearly to [0, 1] from [-100, -10])
      - Count of active APs (RSSI > -99)
      - Mean of active RSSIs
      - Max of active RSSIs
      - Min of active RSSIs
      - Standard deviation of active RSSIs
    """
    # 2D check
    if rssi_matrix.ndim == 1:
        rssi_matrix = rssi_matrix.reshape(1, -1)

    n_samples, n_features = rssi_matrix.shape
    
    # Normalized raw values
    normalized_raw = np.clip((rssi_matrix - (-100.0)) / (-10.0 - (-100.0)), 0.0, 1.0)
    
    stats = []
    for i in range(n_samples):
        row = rssi_matrix[i]
        active_mask = (row > -99.0)
        count = int(active_mask.sum())
        
        if count > 0:
            active_rssi = row[active_mask]
            mean_val = float(active_rssi.mean())
            max_val = float(active_rssi.max())
            min_val = float(active_rssi.min())
            std_val = float(active_rssi.std()) if count > 1 else 0.0
        else:
            mean_val = -100.0
            max_val = -100.0
            min_val = -100.0
            std_val = 0.0
            
        # Scale stat features to [0, 1] roughly
        norm_count = count / max(1.0, float(n_features))
        norm_mean = (mean_val - (-100.0)) / 90.0
        norm_max = (max_val - (-100.0)) / 90.0
        norm_min = (min_val - (-100.0)) / 90.0
        norm_std = std_val / 30.0
        
        stats.append([norm_count, norm_mean, norm_max, norm_min, norm_std])
        
    stats_arr = np.array(stats, dtype=np.float32)
    return np.hstack([normalized_raw, stats_arr])


def augment_data(rssi_matrix: np.ndarray, ref_points: np.ndarray, factor: int = 5) -> Tuple[np.ndarray, np.ndarray]:
    """
    Augments the fingerprint training data by adding random Gaussian noise
    (std dev = 2.0 dBm) to active RSSI values. Leaves missing values (-100) intact.
    """
    augmented_x = [rssi_matrix]
    augmented_y = [ref_points]
    
    n_samples, n_features = rssi_matrix.shape
    for _ in range(factor - 1):
        noise = np.random.normal(0, 2.0, size=(n_samples, n_features))
        mask = (rssi_matrix > -99.0)
        noised_sample = rssi_matrix.copy()
        noised_sample[mask] += noise[mask]
        noised_sample = np.clip(noised_sample, -100.0, -10.0)
        
        augmented_x.append(noised_sample)
        augmented_y.append(ref_points)
        
    return np.vstack(augmented_x), np.vstack(augmented_y)


class IndoorEnsemblePositioner:
    """
    Ensemble positioning model (Gradient Boosting + MLP Regressor) per floor.
    Features:
      - Augmented training set (5x data)
      - Feature engineering (active RSSI stats)
      - Blended prediction
    """

    def __init__(self):
        # Key: "{hospital_id}_floor_{floor}" to a dict of trained models:
        # {"gb_x": Pipeline, "gb_y": Pipeline, "mlp": Pipeline}
        self._models: Dict[str, Dict[str, Pipeline]] = {}

    @staticmethod
    def _key(hospital_id: str, floor: int) -> str:
        return f"{hospital_id}_floor_{floor}"

    def train(
        self,
        hospital_id: str,
        floor: int,
        rssi_matrix: np.ndarray,
        ref_points: np.ndarray,
    ) -> bool:
        """Trains both GB and MLP models on augmented & engineered features."""
        if not HAS_SKLEARN:
            return False
            
        key = self._key(hospital_id, floor)
        n_samples = rssi_matrix.shape[0]

        if n_samples < 5:
            logger.warning(
                f"Ensemble: not enough samples ({n_samples}) for {key}. Need >=5. Skipping."
            )
            return False

        try:
            # 1. Augment training data to improve generalization
            x_aug, y_aug = augment_data(rssi_matrix, ref_points, factor=5)
            
            # 2. Extract engineered features
            features = engineer_features(x_aug)
            
            # 3. Train MLP
            mlp_pipe = Pipeline([
                ("scaler", StandardScaler()),
                ("mlp", MLPRegressor(
                    hidden_layer_sizes=(128, 64, 32),
                    activation="relu",
                    solver="adam",
                    max_iter=800,
                    random_state=42,
                    early_stopping=True,
                    validation_fraction=0.15,
                    n_iter_no_change=25,
                    learning_rate="adaptive",
                    learning_rate_init=0.001,
                    alpha=0.001,
                    tol=1e-4,
                )),
            ])
            mlp_pipe.fit(features, y_aug)
            
            # 4. Train Gradient Boosting regressors (separate for X and Y coordinates)
            gb_x_pipe = Pipeline([
                ("scaler", StandardScaler()),
                ("gb_x", GradientBoostingRegressor(
                    n_estimators=200,
                    max_depth=4,
                    learning_rate=0.05,
                    random_state=42,
                    subsample=0.8,
                ))
            ])
            gb_x_pipe.fit(features, y_aug[:, 0])

            gb_y_pipe = Pipeline([
                ("scaler", StandardScaler()),
                ("gb_y", GradientBoostingRegressor(
                    n_estimators=200,
                    max_depth=4,
                    learning_rate=0.05,
                    random_state=42,
                    subsample=0.8,
                ))
            ])
            gb_y_pipe.fit(features, y_aug[:, 1])

            self._models[key] = {
                "mlp": mlp_pipe,
                "gb_x": gb_x_pipe,
                "gb_y": gb_y_pipe
            }
            
            # Print training accuracy metrics
            pred_mlp = mlp_pipe.predict(features)
            pred_gb_x = gb_x_pipe.predict(features)
            pred_gb_y = gb_y_pipe.predict(features)
            
            blend_x = 0.6 * pred_gb_x + 0.4 * pred_mlp[:, 0]
            blend_y = 0.6 * pred_gb_y + 0.4 * pred_mlp[:, 1]
            
            mae_x = np.mean(np.abs(blend_x - y_aug[:, 0]))
            mae_y = np.mean(np.abs(blend_y - y_aug[:, 1]))
            
            logger.info(
                f"Ensemble trained for {key} on {n_samples} original samples ({x_aug.shape[0]} augmented). "
                f"Training Mean Absolute Error: X={mae_x:.2f}m, Y={mae_y:.2f}m"
            )
            return True
        except Exception as exc:
            logger.error(f"Ensemble training failed for {key}: {exc}")
            return False

    def predict(
        self,
        hospital_id: str,
        floor: int,
        scan_vector: np.ndarray,
    ) -> Optional[Tuple[float, float]]:
        """ Blends predictions from Gradient Boosting (60%) and MLP (40%). """
        key = self._key(hospital_id, floor)
        models = self._models.get(key)
        if models is None:
            return None
            
        try:
            # 1. Feature engineering on single scan vector
            features = engineer_features(scan_vector.reshape(1, -1))
            
            # 2. Get predictions
            pred_mlp = models["mlp"].predict(features)
            pred_gb_x = models["gb_x"].predict(features)
            pred_gb_y = models["gb_y"].predict(features)
            
            # 3. Blend
            est_x = 0.6 * float(pred_gb_x[0]) + 0.4 * float(pred_mlp[0][0])
            est_y = 0.6 * float(pred_gb_y[0]) + 0.4 * float(pred_mlp[0][1])
            
            return (est_x, est_y)
        except Exception as exc:
            logger.error(f"Ensemble prediction failed for {key}: {exc}")
            return None

    def is_trained(self, hospital_id: str, floor: int) -> bool:
        return self._key(hospital_id, floor) in self._models

    def invalidate(self, hospital_id: str) -> None:
        """Drop all trained models for a hospital."""
        prefix = str(hospital_id)
        gone = [k for k in self._models if k.startswith(prefix)]
        for k in gone:
            del self._models[k]
        if gone:
            logger.info(f"Ensemble: invalidated {len(gone)} model(s) for hospital {hospital_id}")


# Process-level singleton — persists trained weights across HTTP requests
mlp_positioner = IndoorEnsemblePositioner()

