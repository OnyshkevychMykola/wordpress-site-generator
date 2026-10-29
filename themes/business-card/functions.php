<?php
add_action( 'wp_enqueue_scripts', function () {
	$directory = get_stylesheet_directory();
	wp_enqueue_style( 'business-card', get_stylesheet_uri(), array(), filemtime( $directory . '/style.css' ) );
	wp_enqueue_script(
		'business-card-animations',
		get_stylesheet_directory_uri() . '/assets/animations.js',
		array(),
		filemtime( $directory . '/assets/animations.js' ),
		true
	);
} );

add_action( 'after_setup_theme', function () {
	add_editor_style( 'style.css' );
} );
