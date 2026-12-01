# numpy 대신 쓰는 아주 작은 3D 벡터/행렬
class Vec(list):
    def __add__(s, o): return Vec(a+b for a,b in zip(s,o))
    __radd__ = __add__
    def __sub__(s, o): return Vec(a-b for a,b in zip(s,o))
    def __mul__(s, k): return Vec(a*k for a in s)
    __rmul__ = __mul__
    def __truediv__(s, k): return Vec(a/k for a in s)
class Mat(list):
    def __matmul__(s, o):
        if isinstance(o[0], (list, tuple)) :
            return Mat([[sum(s[i][k]*o[k][j] for k in range(3)) for j in range(3)] for i in range(3)])
        return Vec(sum(s[i][k]*o[k] for k in range(3)) for i in range(3))
def array(x, dtype=None):
    x = list(x)
    if x and isinstance(x[0], (list, tuple)): return Mat([list(r) for r in x])
    return Vec(float(v) for v in x)
def mean(xs): xs = list(xs); return sum(xs)/len(xs)
