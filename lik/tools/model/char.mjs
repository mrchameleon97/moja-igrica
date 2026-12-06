// Lik: webp teksture razumnih veličina, meshopt
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, meshopt, prune, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions( ALL_EXTENSIONS ).registerDependencies( { 'meshopt.encoder': MeshoptEncoder } );
const [ src, out ] = process.argv.slice( 2 );
const doc = await io.read( src );
for ( const t of doc.getRoot().listTextures() ) console.log( 'TEX', t.getName(), t.getURI(), t.getSize()?.join( 'x' ), t.getMimeType() );
for ( const m of doc.getRoot().listMeshes() ) console.log( 'MESH', m.getName(), m.listPrimitives().map( p => p.getAttribute( 'POSITION' ).getCount() + 'v/' + p.listTargets().length + 't' ).join( ',' ) );
await doc.transform( dedup(), prune() );
const sizeFor = n => /young_lightskinned/.test( n ) ? 2048 : /jpblond|ShiftDress|ponytail|casualsuit|short0|short_messy/.test( n ) ? 1024 : 512;
for ( const t of doc.getRoot().listTextures() ) {
	const s = sizeFor( t.getName() );
	const img = await sharp( Buffer.from( t.getImage() ) ).resize( s, s, { fit: 'inside', withoutEnlargement: true } ).webp( { quality: 90, alphaQuality: 100 } ).toBuffer();
	t.setImage( new Uint8Array( img ) ).setMimeType( 'image/webp' ).setURI( t.getName() + '.webp' );
}
doc.createExtension( ( await import( '@gltf-transform/extensions' ) ).EXTTextureWebP ).setRequired( true );
await doc.transform( meshopt( { encoder: MeshoptEncoder, level: 'medium' } ) );
await io.write( out, doc );
for ( const t of doc.getRoot().listTextures() ) console.log( 'OUT', t.getName(), t.getSize()?.join( 'x' ) );
