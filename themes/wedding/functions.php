<?php
add_action( 'wp_enqueue_scripts', function () {
	$directory = get_stylesheet_directory();
	wp_enqueue_style(
		'wedding-fonts',
		'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=Lato:wght@300;400;700&display=swap',
		array(),
		null
	);
	wp_enqueue_style( 'wedding', get_stylesheet_uri(), array( 'wedding-fonts' ), filemtime( $directory . '/style.css' ) );
} );

add_action( 'after_setup_theme', function () {
	add_editor_style( 'style.css' );
} );
