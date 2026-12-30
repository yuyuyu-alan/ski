"""Damped least squares for per-frame pose residuals plus a shared acceleration prior."""
import numpy as np
from scipy.sparse import diags, kron, csr_matrix
from scipy.sparse.linalg import spsolve


def fit_sequence(mean, curvature, residual):
    n=len(mean)
    size=mean.shape[1]
    smooth=kron(diags([1.,-2.,1.],[0,1,2],shape=(n-2,n)),diags(1/curvature),format='csr')
    stiffness=(smooth.T@smooth).tocsr()

    def jac(x,base):
        # Independent projection blocks + sparse banded temporal coupling.
        blocks=np.empty((*base.shape,size))
        for j in range(size):
            moved=x.copy()
            moved[:,j]+=1e-6
            blocks[:,:,j]=(residual(moved)-base)*1e6
        indices=np.broadcast_to(np.arange(n*size).reshape(n,1,size),blocks.shape)
        return csr_matrix((blocks.ravel(),indices.ravel(),np.arange(0,blocks.size+1,size)),
                          shape=(base.size,n*size))

    x=mean.copy()
    damping=.1
    for _ in range(50):
        base=residual(x)
        jacobian=jac(x,base)
        normal=jacobian.T@jacobian
        g=jacobian.T@base.ravel()+stiffness@x.ravel()
        cost=np.sum(base**2)+np.sum((smooth@x.ravel())**2)
        while True:
            update=spsolve(normal+stiffness+diags(normal.diagonal()*damping),g)
            trial=x-update.reshape(n,-1)
            score=np.sum(residual(trial)**2)+np.sum((smooth@trial.ravel())**2)
            if score<cost:
                x=trial
                damping=max(.0001,damping*.5)
                break
            damping*=5
            if damping>1e6:
                return x
        if cost-score<1e-6*cost:
            break
    return x
