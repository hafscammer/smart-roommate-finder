"""Taste Lab: learns ONE person's roommate preferences from their yes/no answers on example profiles.

* Bayesian logistic regression over 16 interpretable pair features, updated online (diagonal Laplace / assumed-density filtering).
  The prior says "big gaps are bad, shared city and budget are good"; every answer moves the mean and sharpens the precision.
* Active learning: the next example is the one the model is least sure about (high posterior variance, probability near 0.5).
* Thompson sampling (posterior sampling) is available as an alternative exploration strategy.
Weights live in the user's account as plain numbers, so the Node API stays stateless towards this service."""
import numpy as np

FEATS = ["d_sleep", "d_clean", "d_guests", "d_noise", "s_sleep", "s_clean", "s_guests", "s_noise", "bud_ratio", "bud_gap", "same_city", "same_type", "beds_diff", "furn_match", "both_smoke", "tag_jaccard"]
LABELS = {"d_sleep": "Different sleep schedules", "d_clean": "Different tidiness", "d_guests": "Different guest habits", "d_noise": "Different noise levels", "s_sleep": "They keep later hours than you",
          "s_clean": "They are tidier than you", "s_guests": "They host more than you", "s_noise": "They are louder than you", "bud_ratio": "Budgets overlap", "bud_gap": "Budget gap", "same_city": "Same city",
          "same_type": "Same property type", "beds_diff": "Different number of bedrooms", "furn_match": "Same furnishing", "both_smoke": "Both smoke", "tag_jaccard": "Shared tags"}
PRIOR_M = np.array([-1.2, -1.2, -0.8, -1.2, 0, 0, 0, 0, 0.8, -0.8, 0.8, 0.3, -0.3, 0.1, 0.2, 0.6])
PRIOR_P = np.full(len(FEATS), 1 / 2.0 ** 2)
sigmoid = lambda z: 1 / (1 + np.exp(-np.clip(z, -30, 30)))


def vec(row):
    return np.array([float(row[f]) for f in FEATS])


class Taste:
    """Posterior over one person's weights: Bayesian logistic regression with a Gaussian prior, fitted on ALL of their answers with Newton's
    method (Laplace approximation, full covariance). The state is just the history of (feature vector, answer), so it can live in the user's account."""

    def __init__(self, X=None, y=None, hit=0):
        rows = [(list(map(float, r)), int(v)) for r, v in zip(X or [], y or []) if len(r) == len(FEATS)]
        self.X, self.y, self.hit = [r for r, _ in rows], [v for _, v in rows], int(hit); self._fit()

    @property
    def n(self):
        return len(self.y)

    @classmethod
    def from_dict(cls, d):
        return cls(d.get("X"), d.get("y"), d.get("hit", 0)) if isinstance(d, dict) else cls()

    def to_dict(self):
        return {"X": [[round(v, 4) for v in r] for r in self.X], "y": self.y, "hit": self.hit, "n": self.n, "m": [round(float(v), 4) for v in self.m]}

    def _fit(self):
        P0 = np.diag(PRIOR_P); m = PRIOR_M.copy(); H = P0.copy()
        if self.y:
            X, y = np.array(self.X), np.array(self.y, float)
            for _ in range(20):
                s = sigmoid(X @ m); g = PRIOR_P * (m - PRIOR_M) + X.T @ (s - y); H = P0 + (X * (s * (1 - s))[:, None]).T @ X
                step = np.linalg.solve(H, g); m = m - step
                if np.abs(step).max() < 1e-6: break
            s = sigmoid(X @ m); H = P0 + (X * (s * (1 - s))[:, None]).T @ X
        self.m, self.cov = m, np.linalg.inv(H)

    def logit(self, X):
        return np.atleast_2d(X) @ self.m

    def var(self, X):
        X = np.atleast_2d(X); return np.einsum("ij,jk,ik->i", X, self.cov, X)

    def prob(self, X):                                      # predictive probability, softened by the model's own uncertainty
        return sigmoid(self.logit(X) / np.sqrt(1 + np.pi * self.var(X) / 8))

    def acquisition(self, X):                               # uncertainty sampling: unsure about the label AND unsure about the weights
        return (1 - np.abs(2 * self.prob(X) - 1)) * np.sqrt(self.var(X))

    def sample(self, rng):                                  # one plausible taste drawn from the posterior (Thompson sampling)
        return rng.multivariate_normal(self.m, self.cov)

    def update(self, x, y):
        agreed = bool((float(self.prob(x)[0]) >= 0.5) == (int(y) == 1)); self.X.append(list(map(float, x))); self.y.append(int(y)); self.hit += int(agreed); self._fit()
        return agreed

    def explain(self, k=6):
        out = []
        for f, w, w0 in sorted(zip(FEATS, self.m, PRIOR_M), key=lambda t: -abs(t[1]))[:k]:
            mag = abs(w); out.append({"feature": f, "label": LABELS[f], "weight": round(float(w), 2), "shift": round(float(w - w0), 2),
                                      "effect": ("strongly " if mag >= 1.5 else "" if mag >= 0.7 else "slightly ") + ("helps" if w > 0 else "hurts")})
        return out
