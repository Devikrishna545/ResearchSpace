class Convergence:
    def __init__(self,min_improvement:float=0.05): self.min_improvement=min_improvement
    def has_stalled(self,history)->bool:
        if len(history)<3: return False
        s=[v.overall_score for v in history[-3:]]; return (s[1]-s[0])<self.min_improvement and (s[2]-s[1])<self.min_improvement
