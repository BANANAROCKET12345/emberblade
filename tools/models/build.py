"""blender -b --python build.py -- <character> <rig.glb> <out.glb> <face.png>"""
import bpy, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, chars
who, rig, out, face = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=rig)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for o in list(bpy.data.objects):
    if o.type == 'MESH': bpy.data.objects.remove(o, do_unlink=True)
obs = [lib.to_object(b, f'part{i}', sd) for i, (b, sd) in enumerate(chars.CHARS[who]())]
bpy.ops.object.select_all(action='DESELECT')
for o in obs: o.select_set(True)
bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); ob = obs[0]; ob.name = who
mat = bpy.data.materials.new(who); mat.use_nodes = True; nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(face)
col = nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
nt.links.new(tex.outputs['Color'], mix.inputs[6]); nt.links.new(col.outputs['Color'], mix.inputs[7]); nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.85; bsdf.inputs['Metallic'].default_value = 0
ob.data.materials.append(mat); ob.data.color_attributes.active_color = ob.data.color_attributes['Col']
ob.parent = arm; m = ob.modifiers.new('a', 'ARMATURE'); m.object = arm
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_vertex_color='ACTIVE', export_yup=True)
print('BUILT', who, len(ob.data.polygons), 'faces')
