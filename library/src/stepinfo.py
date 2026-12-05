"""Walk a STEP assembly (XCAF) and print leaf names, colors, triangle-free bbox. Usage: stepinfo.py file.step"""
import sys, time
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ColorType
from OCP.TDF import TDF_LabelSequence, TDF_Label
from OCP.TDataStd import TDataStd_Name
from OCP.Quantity import Quantity_Color
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.TopLoc import TopLoc_Location
t=time.time()
doc=TDocStd_Document(TCollection_ExtendedString('d'))
r=STEPCAFControl_Reader(); r.SetColorMode(True); r.SetNameMode(True)
r.ReadFile(sys.argv[1]); r.Transfer(doc)
print('read', round(time.time()-t,1),'s')
st=XCAFDoc_DocumentTool.ShapeTool_s(doc.Main()); ct=XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
def name(l):
    n=TDataStd_Name()
    return n.Get().ToExtString() if l.FindAttribute(TDataStd_Name.GetID_s(), n) else '?'
def col(l):
    c=Quantity_Color()
    for t in (XCAFDoc_ColorType.XCAFDoc_ColorSurf, XCAFDoc_ColorType.XCAFDoc_ColorGen):
        if ct.GetColor(l,t,c): return '#%02x%02x%02x'%(int(c.Red()*255),int(c.Green()*255),int(c.Blue()*255))
    return None
rows=[]
def walk(l, depth, loc, inh):
    ref=TDF_Label()
    if st.IsReference_s(l):
        st.GetReferredShape_s(l, ref); loc=loc*st.GetLocation_s(l); c=col(l) or inh; nm=name(l); l2=ref
    else: l2=l; c=inh; nm=name(l)
    c=col(l2) or c
    if st.IsAssembly_s(l2):
        seq=TDF_LabelSequence(); st.GetComponents_s(l2, seq)
        for i in range(1, seq.Length()+1): walk(seq.Value(i), depth+1, loc, c)
    else:
        s=st.GetShape_s(l2).Moved(loc); b=Bnd_Box(); BRepBndLib.Add_s(s,b)
        x0,y0,z0,x1,y1,z1=b.Get()
        sub=TDF_LabelSequence(); st.GetSubShapes_s(l2, sub)
        subc=set(col(sub.Value(i)) for i in range(1,sub.Length()+1))
        rows.append((nm, name(l2), c, sorted(x for x in subc if x), [round(v,2) for v in (x0,y0,z0,x1,y1,z1)]))
roots=TDF_LabelSequence(); st.GetFreeShapes(roots)
for i in range(1, roots.Length()+1): walk(roots.Value(i), 0, TopLoc_Location(), None)
print(len(rows),'leaves')
for r_ in rows: print(r_)
